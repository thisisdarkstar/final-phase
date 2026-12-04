import { test } from "node:test";
import assert from "node:assert/strict";
import { parseModelOutput, parseStreamLine, agyArgs } from "../lib/agents/antigravity.mjs";

test("parses `agy models` output into Gemini Pro plan models", () => {
  const out = [
    "Fetching available models...",
    "gemini-4-hydrogen-high\tGemini 4 Hydrogen (High)",
    "gemini-4-hydrogen-medium\tGemini 4 Hydrogen (Medium)",
    "",
  ].join("\n");
  const models = parseModelOutput(out);
  assert.equal(models.length, 2);
  assert.deepEqual(models[0], {
    id: "gemini-4-hydrogen-high",
    name: "Gemini 4 Hydrogen (High)",
    free: false,
    local: false,
    pro: true,
    image: true,
    tools: true,
    context: null,
  });
});

test("builds agy headless args with stream-json, auto-permissions, model and resume", () => {
  assert.deepEqual(
    agyArgs({ prompt: "trim intro", model: "gemini-4-hydrogen-medium", resumeId: "conv-123" }),
    ["-p", "trim intro", "--output-format", "stream-json", "--dangerously-skip-permissions", "--model", "gemini-4-hydrogen-medium", "--resume", "conv-123"],
  );
  assert.deepEqual(
    agyArgs({ prompt: "trim intro", model: "gemini-4-hydrogen-medium", resumeId: "conv-123", unsafe: false }),
    ["-p", "trim intro", "--output-format", "stream-json", "--mode", "accept-edits", "--model", "gemini-4-hydrogen-medium", "--resume", "conv-123"],
  );
});

test("translates agy stream-json tool, response, and result events", () => {
  const state = {};
  const init = parseStreamLine(JSON.stringify({ event: "init", conversation_id: "c1" }), state);
  assert.equal(init.conversationId, "c1");

  const toolStart = parseStreamLine(JSON.stringify({
    event: "step_update",
    step_update: {
      conversation_id: "c1",
      step_index: 2,
      state: "ACTIVE",
      step_type: "tool",
      tool_name: "run_command",
      tool_info: { name: "run_command", parameters: { CommandLine: "ffmpeg -i in.mp4 out.mp4" } },
    },
  }), state);
  assert.equal(toolStart.events[0].kind, "tool");
  assert.equal(toolStart.events[0].name, "Bash");

  const toolDone = parseStreamLine(JSON.stringify({
    event: "step_update",
    step_update: {
      conversation_id: "c1",
      step_index: 2,
      state: "DONE",
      step_type: "tool",
      tool_name: "run_command",
      tool_info: { output: "ok" },
    },
  }), state);
  assert.equal(toolDone.events[0].kind, "result");
  assert.equal(toolDone.events[0].ok, true);

  parseStreamLine(JSON.stringify({
    event: "step_update",
    step_update: { conversation_id: "c1", step_index: 3, state: "ACTIVE", step_type: "agent_response", text_delta: "All " },
  }), state);
  const respDone = parseStreamLine(JSON.stringify({
    event: "step_update",
    step_update: {
      conversation_id: "c1",
      step_index: 3,
      state: "DONE",
      step_type: "agent_response",
      text_delta: "done!",
      usage: { total_tokens: 1500 },
    },
  }), state);
  assert.equal(respDone.events[0].kind, "text");
  assert.equal(respDone.events[0].text, "All done!");
  assert.equal(respDone.events[1].kind, "usage");
  assert.equal(respDone.events[1].tokens, 1500);

  const res = parseStreamLine(JSON.stringify({
    event: "result",
    result: { conversation_id: "c1", status: "SUCCESS", response: "All done!", usage: { total_tokens: 1500 } },
  }), state);
  assert.equal(res.events[0].kind, "turn-end");
  assert.equal(res.result.ok, true);
  assert.equal(res.result.usage.proPlan, true);
});
