import { test } from "node:test";
import assert from "node:assert/strict";
import { initEdl, applyRangeAction, edlDiff } from "../lib/edl.mjs";
import { runChecks } from "../lib/checks.mjs";

test("edlDiff computes delta seconds, cuts, and speedups", () => {
  const before = initEdl("a.mp4", 120);
  let after = applyRangeAction(before, 0, 30, "cut", 1);
  after = applyRangeAction(after, 60, 100, "speed", 4);
  const d = edlDiff(before, after);
  assert.equal(d.cuts, 1);
  assert.equal(d.speeds, 1);
  assert.equal(d.effectiveSeconds, 60);
  assert.equal(d.deltaSeconds, -60);
});

test("runChecks flags dead intro, long episode, and unedited timeline", () => {
  const edl = initEdl("game.mp4", 1800);
  const analysis = {
    video: "game.mp4",
    duration: 1800,
    windows: [
      { t0: 0, t1: 20, avgRms: -48, maxRms: -45, vdiff: 2 },
      { t0: 20, t1: 1800, avgRms: -22, maxRms: -10, vdiff: 50 },
    ],
  };
  const res = runChecks({ video: "game.mp4", duration: 1800, edl, analysis });
  assert.equal(res.ok, false);
  const ids = res.checks.map((c) => c.id);
  assert.ok(ids.includes("too-long"));
  assert.ok(ids.includes("dead-intro"));
  assert.ok(ids.includes("unedited"));
});
