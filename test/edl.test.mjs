import { test } from "node:test";
import assert from "node:assert/strict";
import { initEdl, applyRangeAction, effectiveDuration, autoGenerateEdl } from "../lib/edl.mjs";
import { atempoChain, mapRawTimeToOutput } from "../lib/render.mjs";

test("applyRangeAction splits and merges contiguous EDL segments cleanly", () => {
  let edl = initEdl("demo.mp4", 120);
  edl = applyRangeAction(edl, 0, 20, "cut", 1);
  edl = applyRangeAction(edl, 40, 80, "speed", 4);
  assert.equal(edl.segments.length, 4);
  assert.equal(edl.segments[0].action, "cut");
  assert.equal(edl.segments[1].action, "keep");
  assert.equal(edl.segments[2].action, "speed");
  assert.equal(edl.segments[3].action, "keep");
  // effective: 0 + 20 + (40/4) + 40 = 70s
  assert.equal(Math.round(effectiveDuration(edl)), 70);
});

test("autoGenerateEdl cuts quiet static intro and compacts long video", () => {
  const windows = [];
  for (let i = 0; i < 60; i++) {
    const t0 = i * 10;
    const t1 = t0 + 10;
    if (i < 5) windows.push({ t0, t1, avgRms: -45, maxRms: -42, vdiff: 3 }); // loading
    else if (i % 5 === 0) windows.push({ t0, t1, avgRms: -18, maxRms: -10, vdiff: 85 }); // highlight
    else windows.push({ t0, t1, avgRms: -32, maxRms: -28, vdiff: 35 }); // travel
  }
  const edl = autoGenerateEdl({ video: "game.mp4", duration: 600, windows }, { targetMinutes: 8, speedFactor: 4 });
  assert.ok(effectiveDuration(edl) < 600);
  assert.equal(edl.segments[0].action, "cut");
});

test("atempoChain chains filters for speeds outside [0.5, 2.0]", () => {
  assert.equal(atempoChain(1), "");
  assert.equal(atempoChain(4), "atempo=2.0,atempo=2.0000");
  assert.equal(atempoChain(0.25), "atempo=0.5,atempo=0.5000");
});

test("mapRawTimeToOutput maps timestamps across cuts and speedups", () => {
  const segs = [
    { start: 0, end: 10, action: "cut", speed: 1 },
    { start: 10, end: 30, action: "keep", speed: 1 },
    { start: 30, end: 70, action: "speed", speed: 4 },
  ];
  assert.equal(mapRawTimeToOutput(segs, 5), null);
  assert.equal(mapRawTimeToOutput(segs, 20), 10);
  assert.equal(mapRawTimeToOutput(segs, 50), 25);
});
