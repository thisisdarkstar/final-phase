import { test } from "node:test";
import assert from "node:assert/strict";
import { pickCandidateTimes } from "../lib/thumbs.mjs";
import { buildScriptPrompt, buildResearchPrompt } from "../lib/studio.mjs";
import { isServable } from "../lib/project.mjs";

test("pickCandidateTimes returns spaced high-action timestamps", () => {
  const analysis = {
    duration: 120,
    windows: [
      { t0: 0, t1: 10, maxRms: -40, vdiff: 5 },
      { t0: 20, t1: 30, maxRms: -10, vdiff: 80 },
      { t0: 60, t1: 70, maxRms: -12, vdiff: 75 },
      { t0: 100, t1: 110, maxRms: -8, vdiff: 90 },
    ],
  };
  const times = pickCandidateTimes(120, analysis, 3);
  assert.equal(times.length, 3);
  assert.deepEqual(times, [25, 65, 105]);
});

test("buildScriptPrompt and buildResearchPrompt include topic and structure", () => {
  const sp = buildScriptPrompt({ title: "Egg Stealer Ep 1", style: "Funny", targetMinutes: 14 });
  assert.ok(sp.includes("Egg Stealer Ep 1"));
  assert.ok(sp.includes("De-Slop"));
  const rp = buildResearchPrompt({ topic: "Steal An Egg", goal: "Hooks" });
  assert.ok(rp.includes("Steal An Egg"));
});

test("isServable allows .final-phase-lite thumbs and audio assets only", () => {
  assert.equal(isServable(".final-phase-lite/thumbs/cand_1.jpg"), true);
  assert.equal(isServable(".final-phase-lite/audio/tts_1.wav"), true);
  assert.equal(isServable(".final-phase-lite/notes.json"), false);
});
