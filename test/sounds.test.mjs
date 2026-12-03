import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSoundLibrary, resolveSoundFile } from "../lib/sounds.mjs";
import { loadExternalCatalog } from "../lib/kits.mjs";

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
