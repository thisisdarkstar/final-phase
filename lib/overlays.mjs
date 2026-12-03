// Local Overlay Studio: GIF/image uploads, URL imports, and built-in transparent meme/reaction SVG overlays.
import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { NOTES_DIR } from "./notes.mjs";

const OVERLAYS_DIR = "overlays";

export const STARTER_MEME_OVERLAYS = [
  { id: "run", title: "RUN!! Banner", category: "Gaming", bg: "#991b1b", fg: "#ffffff", stroke: "#ef4444", text: "RUN!!" },
  { id: "noway", title: "NO WAY!! Pop", category: "Reaction", bg: "#1e1b4b", fg: "#facc15", stroke: "#f59e0b", text: "NO WAY!!" },
  { id: "bonk", title: "BONK!", category: "Comedy", bg: "#451a03", fg: "#fb923c", stroke: "#f97316", text: "BONK!" },
  { id: "speed4x", title: "4x >> Speed Badge", category: "Pacing", bg: "#18181b", fg: "#ffd166", stroke: "#f59e0b", text: "4x >>" },
  { id: "fail", title: "MISSION FAILED", category: "Comedy", bg: "#27272a", fg: "#f87171", stroke: "#ef4444", text: "FAIL" },
  { id: "hugew", title: "HUGE W!", category: "Reaction", bg: "#052e16", fg: "#4ade80", stroke: "#22c55e", text: "HUGE W!" },
  { id: "waitforit", title: "WAIT FOR IT...", category: "Hook", bg: "#0f172a", fg: "#38bdf8", stroke: "#0ea5e9", text: "WAIT FOR IT..." },
  { id: "subscribe", title: "SUBSCRIBE", category: "CTA", bg: "#b91c1c", fg: "#ffffff", stroke: "#fca5a5", text: "SUBSCRIBE" },
];

export function starterOverlaySvg(preset) {
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 120" width="420" height="120">
  <rect x="8" y="10" width="404" height="100" rx="22" fill="${preset.bg}" fill-opacity="0.92" stroke="${preset.stroke}" stroke-width="5"/>
  <text x="210" y="75" text-anchor="middle" font-family="Impact, 'Arial Black', sans-serif" font-size="48" font-weight="900" letter-spacing="2" fill="${preset.fg}">${esc(preset.text)}</text>
</svg>`;
}

export async function overlaysDir(root) {
  const dir = path.join(root, NOTES_DIR, OVERLAYS_DIR);
  await mkdir(dir, { recursive: true });
  return dir;
}

export async function listOverlays(root) {
  const dir = path.join(root, NOTES_DIR, OVERLAYS_DIR);
  try {
    const files = await readdir(dir);
    const out = [];
    for (const f of files) {
      if (!/\.(gif|png|jpe?g|webp|svg)$/i.test(f)) continue;
      const s = await stat(path.join(dir, f)).catch(() => null);
      if (s?.isFile()) {
        out.push({
          name: f,
          path: `${NOTES_DIR}/${OVERLAYS_DIR}/${f}`,
          size: s.size,
          mtime: s.mtimeMs,
          kind: /\.gif$/i.test(f) ? "gif" : "image",
        });
      }
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  } catch {
    return [];
  }
}

export async function saveOverlayFile(root, filename, dataUrl) {
  const m = /^data:([^;]+);base64,(.+)$/.exec(String(dataUrl ?? ""));
  if (!m) return null;
  const extMatch = /\.(gif|png|jpe?g|webp|svg)$/i.exec(String(filename ?? ""));
  const mime = m[1].toLowerCase();
  const ext = extMatch
    ? extMatch[1].toLowerCase()
    : mime.includes("gif")
      ? "gif"
      : mime.includes("webp")
        ? "webp"
        : mime.includes("svg")
          ? "svg"
          : mime.includes("jpeg") || mime.includes("jpg")
            ? "jpg"
            : "png";
  const base = String(filename || "overlay").replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32) || "overlay";
  const name = `${base}_${Date.now().toString(36)}.${ext}`;
  const dir = await overlaysDir(root);
  await writeFile(path.join(dir, name), Buffer.from(m[2], "base64"));
  return { name, path: `${NOTES_DIR}/${OVERLAYS_DIR}/${name}`, kind: ext === "gif" ? "gif" : "image" };
}

export async function importOverlayFromUrl(root, rawUrl, label = "") {
  let u;
  try {
    u = new URL(String(rawUrl ?? "").trim());
  } catch {
    throw new Error("Invalid overlay URL.");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http/https overlay URLs are supported.");
  const res = await fetch(u.href, {
    headers: { "User-Agent": "Mozilla/5.0 FinalPhaseStudio/1.0" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  const extFromUrl = /\.(gif|png|jpe?g|webp|svg)(?:$|\?)/i.exec(u.pathname)?.[1]?.toLowerCase();
  const ext = extFromUrl || (ct.includes("gif") ? "gif" : ct.includes("webp") ? "webp" : ct.includes("svg") ? "svg" : ct.includes("jpeg") || ct.includes("jpg") ? "jpg" : "png");
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error("Downloaded image/GIF is empty.");
  if (buf.length > 15 * 1024 * 1024) throw new Error("Overlay file exceeds 15 MB limit.");
  const rawBase = String(label || path.basename(u.pathname, path.extname(u.pathname)) || "overlay");
  const clean = rawBase.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/_+/g, "_").slice(0, 36) || "overlay";
  const name = `${clean}_${Date.now().toString(36)}.${ext}`;
  const dir = await overlaysDir(root);
  await writeFile(path.join(dir, name), buf);
  return { name, path: `${NOTES_DIR}/${OVERLAYS_DIR}/${name}`, size: buf.length, kind: ext === "gif" ? "gif" : "image" };
}

export async function createStarterOverlay(root, presetId) {
  const preset = STARTER_MEME_OVERLAYS.find((x) => x.id === presetId);
  if (!preset) throw new Error("Unknown starter overlay preset.");
  const dir = await overlaysDir(root);
  const name = `meme_${preset.id}.svg`;
  const dest = path.join(dir, name);
  await writeFile(dest, starterOverlaySvg(preset), "utf8");
  return { name, path: `${NOTES_DIR}/${OVERLAYS_DIR}/${name}`, title: preset.title, kind: "image" };
}

export function mapImgflipMemes(memes, query = "") {
  const q = String(query ?? "").trim().toLowerCase();
  return (memes ?? [])
    .filter((m) => !q || String(m.name || "").toLowerCase().includes(q))
    .slice(0, 18)
    .map((m) => ({ title: m.name, url: m.url, thumbUrl: m.url, kind: /\.gif$/i.test(m.url) ? "gif" : "image", source: "Imgflip" }));
}

export function mapOddbitItems(items) {
  return (items ?? [])
    .filter((it) => it?.imageUrl)
    .map((it) => ({
      title: it.caption || (it.tags || []).join(", ") || "Reaction",
      url: it.imageUrl,
      thumbUrl: it.posterUrl || it.imageUrl,
      kind: it.kind === "gif" || /\.gif$/i.test(it.imageUrl) ? "gif" : "image",
      source: "Oddbit",
    }));
}

export async function searchMemesAndGifs({ query = "", tag = "reactions", giphyKey = "" } = {}) {
  const q = String(query ?? "").trim();
  const key = String(giphyKey || process.env.GIPHY_API_KEY || "").trim();
  if (key) {
    const ep = q
      ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&limit=18&rating=pg-13`
      : `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(key)}&limit=18&rating=pg-13`;
    const res = await fetch(ep, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`GIPHY returned HTTP ${res.status}`);
    const data = await res.json();
    return (data.data ?? []).map((g) => ({
      title: g.title || q || "GIF",
      url: g.images?.original?.url || g.images?.downsized?.url,
      thumbUrl: g.images?.fixed_height_small?.url || g.images?.downsized_medium?.url || g.images?.original?.url,
      kind: "gif",
      source: "GIPHY",
    })).filter((x) => x.url);
  }
  const results = [];
  if (q) {
    const res = await fetch("https://api.imgflip.com/get_memes", { signal: AbortSignal.timeout(10000) });
    if (res.ok) {
      const json = await res.json();
      results.push(...mapImgflipMemes(json?.data?.memes, q));
    }
  }
  if (!results.length || !q) {
    const t = encodeURIComponent(String(tag || "reactions").trim() || "reactions");
    const res = await fetch(`https://oddbit.meme/api/random?lang=en&kind=gif&count=12&tag=${t}`, {
      headers: { "User-Agent": "FinalPhaseStudio/1.0" },
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) {
      const json = await res.json();
      results.push(...mapOddbitItems(json?.items));
    }
  }
  if (!results.length && !q) {
    const res = await fetch("https://api.imgflip.com/get_memes", { signal: AbortSignal.timeout(10000) });
    if (res.ok) {
      const json = await res.json();
      results.push(...mapImgflipMemes(json?.data?.memes, ""));
    }
  }
  return results.slice(0, 24);
}
