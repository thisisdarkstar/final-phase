import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { isPrivateIp, assertPublicUrl, safeFetchMedia, sniffAudioExt, sniffImageExt, sanitizeSvg } from "../lib/net-safety.mjs";
import { importAudioFromUrl, saveAudioFile } from "../lib/audio.mjs";
import { importOverlayFromUrl, saveOverlayFile } from "../lib/overlays.mjs";
import { safeJoin } from "../lib/project.mjs";

test("isPrivateIp identifies loopback, RFC1918, CGNAT, link-local, and IPv6 local addresses", () => {
  for (const ip of ["127.0.0.1", "10.0.0.5", "172.16.0.1", "172.31.255.254", "192.168.1.10", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::", "fc00::1", "fd12::1", "fe80::1%eth0", "::ffff:127.0.0.1", "::ffff:7f00:1"]) {
    assert.equal(isPrivateIp(ip), true, `Expected private/blocked IP: ${ip}`);
  }
  for (const ip of ["8.8.8.8", "1.1.1.1", "142.250.190.46", "2606:4700:4700::1111"]) {
    assert.equal(isPrivateIp(ip), false, `Expected public IP: ${ip}`);
  }
});

test("assertPublicUrl rejects localhost, credentialed URLs, and private DNS resolutions", async () => {
  await assert.rejects(() => assertPublicUrl("http://localhost:4848/secret"), /Blocked local/);
  await assert.rejects(() => assertPublicUrl("http://user:pass@example.com/a.mp3"), /credentials/);
  await assert.rejects(
    () => assertPublicUrl("https://evil.example/sound.mp3", { lookup: async () => [{ address: "169.254.169.254" }] }),
    /private or loopback/,
  );
  const ok = await assertPublicUrl("https://cdn.example/sound.mp3", { lookup: async () => [{ address: "93.184.216.34" }] });
  assert.equal(ok.hostname, "cdn.example");
});

test("safeFetchMedia blocks redirects targeting private metadata endpoints", async () => {
  const mockLookup = async (host) => (host === "public.example" ? [{ address: "93.184.216.34" }] : [{ address: "127.0.0.1" }]);
  const mockFetch = async () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } });
  await assert.rejects(
    () => safeFetchMedia("https://public.example/file.png", { lookup: mockLookup, fetchImpl: mockFetch }),
    /private or loopback/,
  );
});

test("sniffAudioExt and sniffImageExt validate real file headers and reject disguised HTML/EXE", () => {
  const wavHdr = Buffer.from("524946462400000057415645", "hex");
  const mp3Hdr = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00]);
  const pngHdr = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const gifHdr = Buffer.from("GIF89a\x01\x00\x01\x00", "ascii");
  const htmlFake = Buffer.from("<html><script>alert(1)</script></html>", "utf8");
  const exeFake = Buffer.from("MZ\x90\x00\x03\x00\x00\x00", "binary");

  assert.equal(sniffAudioExt(wavHdr), "wav");
  assert.equal(sniffAudioExt(mp3Hdr), "mp3");
  assert.equal(sniffAudioExt(htmlFake), null);
  assert.equal(sniffAudioExt(exeFake), null);

  assert.equal(sniffImageExt(pngHdr), "png");
  assert.equal(sniffImageExt(gifHdr), "gif");
  assert.equal(sniffImageExt(htmlFake), null);
  assert.equal(sniffImageExt(exeFake), null);
});

test("sanitizeSvg removes script tags, foreignObject, inline handlers, and javascript URIs", () => {
  const dirty = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>fetch('/api')</script><foreignObject><div>x</div></foreignObject><a href="javascript:alert(2)"><rect width="10" height="10" onclick="evil()"/></a></svg>`;
  const clean = sanitizeSvg(dirty);
  assert.equal(/<script/i.test(clean), false);
  assert.equal(/foreignObject/i.test(clean), false);
  assert.equal(/onload|onclick/i.test(clean), false);
  assert.equal(/javascript:/i.test(clean), false);
  assert.ok(clean.includes("<rect"));
});

test("media upload and remote import enforce magic bytes and sanitize SVG", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fpl-sec-"));
  try {
    const fakePng = `data:image/png;base64,${Buffer.from("<html>bad</html>").toString("base64")}`;
    assert.equal(await saveOverlayFile(dir, "bad.png", fakePng), null);

    const dirtySvg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="x()"><script>alert(1)</script><rect width="20" height="20"/></svg>').toString("base64")}`;
    const savedSvg = await saveOverlayFile(dir, "badge.svg", dirtySvg);
    assert.ok(savedSvg?.name.endsWith(".svg"));
    const diskSvg = await readFile(path.join(dir, ...savedSvg.path.split("/")), "utf8");
    assert.equal(/<script|onload/i.test(diskSvg), false);

    const fakeMp3 = `data:audio/mpeg;base64,${Buffer.from("not audio at all").toString("base64")}`;
    assert.equal(await saveAudioFile(dir, "bad.mp3", fakeMp3), null);

    const mockLookup = async () => [{ address: "93.184.216.34" }];
    await assert.rejects(
      () => importAudioFromUrl(dir, "https://public.example/fake.mp3", "fake", { lookup: mockLookup, fetchImpl: async () => new Response("<html>nope</html>", { status: 200 }) }),
      /not a recognized audio format/,
    );
    await assert.rejects(
      () => importOverlayFromUrl(dir, "https://public.example/fake.gif", "fake", { lookup: mockLookup, fetchImpl: async () => new Response("MZ\x90\x00bad", { status: 200 }) }),
      /not a valid image/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("safeJoin rejects traversal and sibling prefix directories", () => {
  const root = path.resolve("project-root");
  assert.equal(safeJoin(root, "../secret.txt"), null);
  assert.equal(safeJoin(root, "sub/../../secret.txt"), null);
  assert.ok(safeJoin(root, ".final-phase-lite/overlays/a.png")?.startsWith(root));
});
