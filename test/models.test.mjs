import { test } from "node:test";
import assert from "node:assert/strict";
import { parseModelOutput, runArgs } from "../lib/agents/opencode.mjs";
import { findBin, needsShell } from "../lib/agents/bin.mjs";

const verbose = `opencode/big-pickle
{
  "name": "Big Pickle",
  "cost": { "input": 0, "output": 0 },
  "capabilities": { "input": { "image": true }, "toolcall": true },
  "limit": { "context": 200000 }
}
anthropic/claude-sonnet-4
{
  "name": "Claude Sonnet 4",
  "cost": { "input": 3, "output": 15 },
  "capabilities": { "input": { "image": true }, "toolcall": true }
}
`;

// What OpenCode 2.x prints: plain ids, no prices, no JSON.
const plain = `opencode/beam-free
opencode/big-pickle
opencode/nemotron-3.5-super-vl-free
ollama/llama3.2
`;

test("old --verbose output keeps prices, capabilities and context", () => {
  const models = parseModelOutput(verbose);
  assert.equal(models.length, 2);
  assert.deepEqual(models[0], {
    id: "opencode/big-pickle", name: "Big Pickle", free: true, local: false,
    input: 0, output: 0, image: true, tools: true, context: 200000,
  });
  assert.equal(models[1].free, false);
  assert.equal(models[1].input, 3);
});

test("plain OpenCode 2.x output still yields a usable model list", () => {
  const models = parseModelOutput(plain);
  assert.equal(models.length, 4);
  assert.deepEqual(models.map((m) => m.id), [
    "opencode/beam-free", "opencode/big-pickle", "opencode/nemotron-3.5-super-vl-free", "ollama/llama3.2",
  ]);
  assert.equal(models[0].free, true);
  assert.equal(models[2].image, true);
  assert.equal(models[3].local, true);
  assert.equal(models[3].free, true);
  assert.equal(models[0].input, null); // no price in the plain output
});

test("help/error text is not mistaken for models", () => {
  assert.deepEqual(parseModelOutput("DESCRIPTION\n  List all available models\n\nERROR\n  Unrecognized flag: --verbose\n"), []);
});

test("run flags work on OpenCode 2.x (no --dir)", () => {
  const a = runArgs({ prompt: "make it red", model: "opencode/big-pickle", title: "A note" });
  assert.equal(a.includes("--dir"), false);
  assert.equal(a.includes("--auto"), true);
  assert.deepEqual(a.slice(0, 3), ["run", "--format", "json"]);
  assert.ok(a.includes("-m"));
  assert.ok(a.includes("--title"));
  assert.equal(a.at(-1), "make it red");
  const resumed = runArgs({ prompt: "again", resumeId: "ses_1", fork: true });
  assert.ok(resumed.includes("--session"));
  assert.ok(resumed.includes("--fork"));
  assert.equal(resumed.includes("--title"), false);
});

test("the Windows path picker skips npm's extensionless shim", () => {
  const where = "C:\\Users\\me\\AppData\\Roaming\\npm\\opencode\nC:\\Users\\me\\AppData\\Roaming\\npm\\opencode.cmd\n";
  const found = findBin("opencode", [], () => where);
  if (process.platform === "win32") {
    assert.match(found, /\.cmd$/i);
    assert.equal(needsShell(found), true);
  } else {
    assert.equal(found, "C:\\Users\\me\\AppData\\Roaming\\npm\\opencode");
  }
});
