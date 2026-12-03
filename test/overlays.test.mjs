import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { isServable } from "../lib/project.mjs";
import { createStarterOverlay, importOverlayFromUrl, listOverlays, mapImgflipMemes, mapOddbitItems, STARTER_MEME_OVERLAYS } from "../lib/overlays.mjs";

test("isServable allows .final-phase-lite overlay gifs and svgs", () => {
  assert.equal(isServable(".final-phase-lite/overlays/meme_run.svg"), true);
  assert.equal(isServable(".final-phase-lite/overlays/funny.gif"), true);
  assert.equal(isServable(".final-phase-lite/overlays/evil.exe"), false);
});

test("createStarterOverlay writes SVG and listOverlays returns it", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fpl-ovl-"));
  try {
    assert.ok(STARTER_MEME_OVERLAYS.length >= 8);
    const saved = await createStarterOverlay(dir, "run");
    assert.equal(saved.path, ".final-phase-lite/overlays/meme_run.svg");
    const list = await listOverlays(dir);
    assert.equal(list.length, 1);
    assert.equal(list[0].name, "meme_run.svg");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("importOverlayFromUrl rejects non-http URLs", async () => {
  await assert.rejects(() => importOverlayFromUrl(".", "file:///C:/secret.gif"), /http\/https/);
});

test("mapImgflipMemes filters by query and mapOddbitItems normalizes reaction items", () => {
  const memes = mapImgflipMemes([{ name: "Drake Hotline Bling", url: "https://i.imgflip.com/30b1gx.jpg" }, { name: "Two Buttons", url: "https://i.imgflip.com/1g8my4.jpg" }], "drake");
  assert.equal(memes.length, 1);
  assert.equal(memes[0].source, "Imgflip");
  const odd = mapOddbitItems([{ caption: "me irl", imageUrl: "https://i.redd.it/test.gif", kind: "gif", tags: ["reactions"] }]);
  assert.equal(odd.length, 1);
  assert.equal(odd[0].kind, "gif");
  assert.equal(odd[0].source, "Oddbit");
});
