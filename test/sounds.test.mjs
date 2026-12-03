import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSoundLibrary, resolveSoundFile } from "../lib/sounds.mjs";
import { loadExternalCatalog } from "../lib/kits.mjs";
import { importAudioFromUrl, parseMyInstantsHtml } from "../lib/audio.mjs";

test("loadSoundLibrary loads bundled synthesized SFX and music loops", () => {
  const libs = loadSoundLibrary();
  assert.ok(libs.some((s) => s.id === "whoosh" && s.url === "/assets/audio/sfx/whoosh.wav"));
  assert.ok(libs.some((s) => s.id === "music-headline" && s.kind === "music"));
  assert.ok(resolveSoundFile("whoosh")?.endsWith("whoosh.wav"));
});

test("loadExternalCatalog returns array cleanly whether external dir exists or not", () => {
  const list = loadExternalCatalog();
  assert.ok(Array.isArray(list));
});

test("parseMyInstantsHtml extracts sound titles and resolved mp3 URLs", () => {
  const html = `
    <div class="instant">
      <button onclick="play('/media/sounds/movie_1.mp3', 'l1', 'bruh')" type="button"></button>
      <a href="/en/instant/bruh/" class="instant-link link-secondary">BRUH &amp; Co</a>
    </div>
  `;
  const items = parseMyInstantsHtml(html);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "BRUH & Co");
  assert.equal(items[0].url, "https://www.myinstants.com/media/sounds/movie_1.mp3");
});

test("importAudioFromUrl rejects non-http URLs", async () => {
  await assert.rejects(() => importAudioFromUrl(".", "file:///etc/passwd"), /http\/https/);
});
