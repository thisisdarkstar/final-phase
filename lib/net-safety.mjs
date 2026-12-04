// Network SSRF protection, magic-byte file sniffing, and SVG sanitization for remote and uploaded media assets.
import { lookup as dnsLookup } from "node:dns/promises";
import net from "node:net";

const ipv4ToTuple = (ip) => {
  const parts = ip.split(".").map(Number);
  return parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? parts : null;
};

function isPrivateIpv4(ip) {
  const o = ipv4ToTuple(ip);
  if (!o) return true;
  if (o[0] === 0) return true; // 0.0.0.0/8 ("this network")
  if (o[0] === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (o[0] === 100 && o[1] >= 64 && o[1] <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (o[0] === 127) return true; // 127.0.0.0/8 (loopback)
  if (o[0] === 169 && o[1] === 254) return true; // 169.254.0.0/16 (link-local & cloud metadata)
  if (o[0] === 172 && o[1] >= 16 && o[1] <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (o[0] === 192 && o[1] === 0 && o[2] === 0) return true; // 192.0.0.0/24
  if (o[0] === 192 && o[1] === 0 && o[2] === 2) return true; // TEST-NET-1
  if (o[0] === 192 && o[1] === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (o[0] === 198 && (o[1] === 18 || o[1] === 19)) return true; // 198.18.0.0/15 benchmark
  if (o[0] >= 224) return true; // multicast & reserved
  return false;
}

/** Returns true if an IPv4 or IPv6 literal is loopback, link-local, private, multicast, or unspecified. */
export function isPrivateIp(rawIp) {
  let ip = String(rawIp ?? "").trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  if (!ip) return true;
  if (net.isIPv4(ip)) return isPrivateIpv4(ip);
  if (!net.isIPv6(ip)) return true;
  if (ip === "::" || ip === "::1") return true;
  const v4MappedDotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (v4MappedDotted) return isPrivateIpv4(v4MappedDotted[1]);
  const v4MappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(ip);
  if (v4MappedHex) {
    const hi = parseInt(v4MappedHex[1], 16);
    const lo = parseInt(v4MappedHex[2], 16);
    return isPrivateIpv4(`${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`);
  }
  const firstHextetStr = ip.startsWith("::") ? "0" : ip.split(":")[0];
  const first = parseInt(firstHextetStr, 16);
  if (Number.isNaN(first)) return true;
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xffc0) === 0xfec0) return true; // fec0::/10 deprecated site-local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

/** Validates that a URL is public http/https and resolves only to non-private IP addresses. */
export async function assertPublicUrl(rawUrl, { lookup = dnsLookup } = {}) {
  let u;
  try {
    u = new URL(String(rawUrl ?? "").trim());
  } catch {
    throw new Error("Invalid URL.");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error("Only http/https URLs are supported.");
  }
  if (u.username || u.password) {
    throw new Error("URLs containing embedded credentials are not allowed.");
  }
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Blocked local or private hostname.");
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error("Blocked private or loopback IP address.");
    return u;
  }
  const records = await lookup(host, { all: true }).catch(() => []);
  if (!records.length) throw new Error(`Could not resolve hostname: ${host}`);
  for (const rec of records) {
    if (isPrivateIp(rec.address)) {
      throw new Error("Blocked hostname resolving to a private or loopback IP address.");
    }
  }
  return u;
}

/** Fetches a remote asset with per-hop SSRF verification, redirect limit, timeout, and strict byte cap. */
export async function safeFetchMedia(
  rawUrl,
  { maxBytes = 15 * 1024 * 1024, maxRedirects = 4, timeoutMs = 15000, lookup = dnsLookup, fetchImpl = fetch } = {},
) {
  let cur = String(rawUrl ?? "").trim();
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const u = await assertPublicUrl(cur, { lookup });
    const res = await fetchImpl(u.href, {
      headers: { "User-Agent": "Mozilla/5.0 FinalPhaseStudio/1.0" },
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers?.get?.("location");
      if (!loc) throw new Error(`Redirect (HTTP ${res.status}) missing location header.`);
      cur = new URL(loc, u.href).href;
      continue;
    }
    if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
    const lenHdr = Number(res.headers?.get?.("content-length") || 0);
    if (lenHdr > maxBytes) throw new Error(`Remote file exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);

    let buf;
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const chunks = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new Error(`Remote file exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
          }
          chunks.push(Buffer.from(value));
        }
      } finally {
        reader.releaseLock?.();
      }
      buf = Buffer.concat(chunks);
    } else {
      buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > maxBytes) throw new Error(`Remote file exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
    }
    if (!buf.length) throw new Error("Downloaded file is empty.");
    return { buf, contentType: (res.headers?.get?.("content-type") || "").toLowerCase(), finalUrl: u };
  }
  throw new Error("Too many redirects while downloading media.");
}

/** Sniffs audio container/stream magic bytes and returns a safe extension or null if invalid. */
export function sniffAudioExt(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WAVE") {
    return "wav";
  }
  if (buf.subarray(0, 4).toString("ascii") === "OggS") return "ogg";
  if (buf.subarray(0, 3).toString("ascii") === "ID3") return "mp3";
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return "mp3";
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return "webm";
  if (buf.length >= 12 && buf.subarray(4, 8).toString("ascii") === "ftyp") return "m4a";
  return null;
}

/** Sniffs image/GIF/SVG magic bytes and returns a safe extension or null if unrecognized. */
export function sniffImageExt(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;
  const head6 = buf.subarray(0, 6).toString("ascii");
  if (head6 === "GIF87a" || head6 === "GIF89a") return "gif";
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
    return "png";
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return "webp";
  }
  const sample = buf.subarray(0, Math.min(buf.length, 4096)).toString("utf8").replace(/^\uFEFF/, "").trimStart();
  const stripped = sample.replace(/^(?:<\?xml[\s\S]*?\?>|<!DOCTYPE[\s\S]*?>|<!--[\s\S]*?-->|\s)+/i, "");
  if (/^<svg\b/i.test(stripped)) {
    const full = buf.toString("utf8");
    if (/<\/svg\s*>/i.test(full) || /xmlns=["']http:\/\/www\.w3\.org\/2000\/svg["']/i.test(stripped)) return "svg";
  }
  return null;
}

/** Strips active script tags, foreignObject blocks, event handlers, and javascript: URIs from SVG text. */
export function sanitizeSvg(svgText) {
  return String(svgText ?? "")
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<script\b[^>]*\/\s*>/gi, "")
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, "")
    .replace(/<iframe\b[\s\S]*?<\/iframe\s*>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|xlink:href|src)\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html)[^']*')/gi, '$1="#"');
}
