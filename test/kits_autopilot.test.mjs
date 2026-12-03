import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { BUILTIN_KITS, listKits, saveCustomKit, applyKitToProject } from "../lib/kits.mjs";
import { createAutopilot } from "../lib/autopilot.mjs";

test("BUILTIN_KITS provides open HyperFrames starter bundles and supports custom save/apply", async () => {
  assert.ok(BUILTIN_KITS.length >= 4);
  const tmp = await mkdtemp(path.join(os.tmpdir(), "fp-kits-"));
  try {
    await saveCustomKit(tmp, { id: "my-kit", name: "My Kit", promptRules: "Fast cuts" });
    const all = await listKits(tmp);
    assert.ok(all.some((k) => k.id === "my-kit" && k.custom));
    const applied = await applyKitToProject(tmp, "my-kit");
    assert.equal(applied.file, "index.html");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("createAutopilot enqueues and stops items cleanly", () => {
  const ap = createAutopilot({ root: os.tmpdir() });
  const st = ap.enqueue([{ video: "part1.mp4", targetMinutes: 12, speedFactor: 4 }]);
  assert.equal(st.queue.length, 1);
  assert.equal(st.queue[0].outputName, "part1_Episode.mp4");
  const stopped = ap.stop();
  assert.ok(stopped.queue[0].status === "stopped" || stopped.queue[0].status === "running");
});
