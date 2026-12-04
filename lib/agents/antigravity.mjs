// Antigravity (`agy` CLI): runs Gemini models on your logged-in Google / Antigravity Pro plan in your project
// folder. This file never reads or stores your login; it invokes `agy -p --output-format stream-json`, translates its
// live step_update events for the window, and tracks session history in memory.
import { spawn, execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describeTool, LITE_MARK, liteNoteText } from "../transcript.mjs";
import { findBin, needsShell } from "./bin.mjs";

const WIN = process.platform === "win32";
export const NAME = "Antigravity (Gemini)";

const clip = (s, n) => {
  s = String(s ?? "").replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
};

/** Where `agy` is: on the PATH, or in its standard per-user install location. */
export function findAntigravity() {
  if (process.env.LITE_AGY_BIN) return process.env.LITE_AGY_BIN;
  const home = os.homedir();
  return findBin(
    "agy",
    WIN
      ? [path.join(home, "AppData", "Local", "agy", "bin", "agy.exe")]
      : [path.join(home, ".local", "bin", "agy"), "/opt/homebrew/bin/agy", "/usr/local/bin/agy"],
  );
}

/** Parses `agy models` output (`id\tDisplay Name`) into model entries. Exported for tests. */
export function parseModelOutput(out) {
  const models = [];
  for (const raw of String(out ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^fetching\b/i.test(line)) continue;
    const parts = line.split(/\t+/);
    const id = parts[0]?.trim();
    if (!id || /\s/.test(id)) continue;
    const name = parts[1]?.trim() || id;
    models.push({ id, name, free: false, local: false, pro: true, image: true, tools: true, context: null });
  }
  return models;
}

/** Lists available Antigravity / Gemini models from `agy models`. */
export function listModels(bin, cwd) {
  const opts = { cwd, encoding: "utf8", maxBuffer: 8 * 1024 * 1024, timeout: 30000, shell: needsShell(bin), windowsHide: true };
  return new Promise((resolve) => {
    execFile(bin, ["models"], opts, (_err, out) => resolve(parseModelOutput(out)));
  });
}

// Session store persisted per-project in <root>/.final-phase-lite/agy-sessions.json.
const sessions = new Map(); // id -> { id, title, model, mtime, root, events: [] }
const loadedRoots = new Set();

function ensureLoaded(root) {
  if (!root || loadedRoots.has(root)) return;
  loadedRoots.add(root);
  const file = path.join(root, ".final-phase-lite", "agy-sessions.json");
  if (!existsSync(file)) return;
  try {
    const arr = JSON.parse(readFileSync(file, "utf8"));
    if (Array.isArray(arr)) {
      for (const s of arr) if (s?.id && !sessions.has(s.id)) sessions.set(s.id, { ...s, root });
    }
  } catch {}
}

function saveRoot(root) {
  if (!root) return;
  try {
    const dir = path.join(root, ".final-phase-lite");
    mkdirSync(dir, { recursive: true });
    const arr = [...sessions.values()]
      .filter((s) => s.root === root)
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 20)
      .map(({ id, title, model, mtime, events }) => ({ id, title, model, mtime, events: events.slice(-400) }));
    writeFileSync(path.join(dir, "agy-sessions.json"), JSON.stringify(arr));
  } catch {}
}

export function listSessions(root, limit = 12) {
  ensureLoaded(root);
  return [...sessions.values()]
    .filter((s) => !root || s.root === root)
    .map(({ id, title, model, mtime }) => ({ agent: "antigravity", id, title, mtime, model }))
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, limit);
}

export function sessionModel(id) {
  return sessions.get(id)?.model ?? null;
}

function recordEvents(id, meta, evs) {
  if (!id) return;
  let s = sessions.get(id);
  if (!s) {
    s = { id, title: meta.title || "Antigravity session", model: meta.model || null, mtime: Date.now(), root: meta.root || null, events: [] };
    sessions.set(id, s);
  }
  s.mtime = Date.now();
  if (meta.model) s.model = meta.model;
  if (meta.root && !s.root) s.root = meta.root;
  if (evs?.length) {
    s.events.push(...evs);
    if (s.events.length > 1500) s.events.splice(0, s.events.length - 1500);
  }
  saveRoot(s.root);
}

/** Polls live events for an Antigravity session. */
export class Follower {
  constructor(id) {
    this.id = id;
    this.cursor = 0;
  }
  async poll() {
    const s = sessions.get(this.id);
    if (!s) return [];
    const evs = s.events.slice(this.cursor);
    this.cursor = s.events.length;
    return evs;
  }
}

const TOOL_MAP = {
  run_command: "Bash",
  view_file: "Read",
  write_to_file: "Write",
  replace_file_content: "Edit",
  multi_replace_file_content: "Edit",
  sed_file: "Edit",
  find_by_name: "Glob",
  grep_search: "Grep",
  list_dir: "Glob",
  read_url_content: "WebFetch",
  search_web: "WebSearch",
  invoke_subagent: "Task",
};

function normalizeToolInput(params = {}) {
  return {
    command: params.CommandLine ?? params.command,
    description: params.Description ?? params.description,
    file_path: params.AbsolutePath ?? params.TargetFile ?? params.Path ?? params.file_path ?? params.SearchPath,
    pattern: params.Pattern ?? params.Query ?? params.pattern,
    query: params.query ?? params.Query,
    url: params.Url ?? params.url,
    prompt: params.Prompt ?? params.prompt,
  };
}

/** Converts one `agy --output-format stream-json` line into window events. Exported for tests. */
export function parseStreamLine(line, state = {}) {
  let e;
  try {
    e = JSON.parse(line);
  } catch {
    return { events: [] };
  }
  if (!e || typeof e !== "object") return { events: [] };
  const ts = Date.now();
  const events = [];
  state.seenTools ??= new Set();
  state.seenResults ??= new Set();
  state.textByStep ??= new Map();

  if (e.event === "init") {
    return { conversationId: e.conversation_id ?? null, events };
  }

  if (e.event === "step_update" && e.step_update) {
    const u = e.step_update;
    const idx = u.step_index;
    const stepId = `agy-${idx}`;
    if (u.step_type === "tool") {
      const rawName = u.tool_name ?? u.tool_info?.name ?? "tool";
      const mapped = TOOL_MAP[rawName] ?? rawName;
      const input = normalizeToolInput(u.tool_info?.parameters ?? {});
      if (!state.seenTools.has(idx) && (u.state === "ACTIVE" || u.state === "DONE" || u.state === "ERROR")) {
        state.seenTools.add(idx);
        const d = describeTool(mapped, input);
        events.push({ kind: "tool", id: stepId, ts, name: mapped, background: false, type: d.kind, label: d.label, detail: d.detail });
      }
      if (!state.seenResults.has(idx) && (u.state === "DONE" || u.state === "ERROR")) {
        state.seenResults.add(idx);
        const err = u.tool_info?.error?.message;
        const out = u.tool_info?.output;
        events.push({ kind: "result", id: stepId, ts, ok: u.state === "DONE", preview: clip(err ?? out, 300) });
      }
    } else if (u.step_type === "agent_response") {
      if (typeof u.text_delta === "string") {
        state.textByStep.set(idx, (state.textByStep.get(idx) ?? "") + u.text_delta);
      }
      if (u.state === "DONE") {
        const text = (state.textByStep.get(idx) ?? "").trim();
        if (text) events.push({ kind: "text", id: stepId, ts, text });
        if (u.usage?.total_tokens) {
          events.push({ kind: "usage", id: `${stepId}-u`, ts, tokens: u.usage.total_tokens, cost: null });
        }
      }
    }
    return { conversationId: u.conversation_id ?? null, events };
  }

  if (e.event === "result" && e.result) {
    const r = e.result;
    const ok = r.status === "SUCCESS";
    events.push({ kind: "turn-end", ts, ok });
    return {
      conversationId: r.conversation_id ?? null,
      events,
      result: {
        ok,
        text: r.response,
        sessionId: r.conversation_id ?? null,
        usage: {
          tokens: r.usage?.total_tokens ?? 0,
          cost: null,
          proPlan: true,
        },
      },
    };
  }

  return { events };
}

/** Builds CLI arguments for `agy -p`. Exported for tests. */
export function agyArgs({ prompt, resumeId, model, unsafe = true }) {
  const args = ["-p", prompt, "--output-format", "stream-json", ...(unsafe ? ["--dangerously-skip-permissions"] : ["--mode", "accept-edits"])];
  if (model) args.push("--model", model);
  if (resumeId) args.push("--resume", resumeId);
  return args;
}

/** Runs one message through `agy -p --output-format stream-json`. */
export function run({ bin, cwd, prompt, resumeId, model, unsafe = true, title, onSession }) {
  const child = spawn(bin, agyArgs({ prompt, resumeId, model, unsafe }), {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    shell: needsShell(bin),
    windowsHide: true,
    env: { ...process.env, FORCE_COLOR: "0" },
  });

  let sessionId = resumeId ?? null;
  const fromLite = String(prompt).startsWith(LITE_MARK);
  const promptEv = {
    kind: "prompt",
    id: `p-${Date.now()}`,
    ts: Date.now(),
    text: clip(fromLite ? liteNoteText(prompt) : prompt, 2000),
    fromLite,
  };
  const meta = { title: title || clip(promptEv.text, 60), model: model ?? null, root: cwd };
  let promptRecorded = false;
  if (sessionId) {
    recordEvents(sessionId, meta, [promptEv]);
    promptRecorded = true;
  }

  const state = {};
  let carry = "";
  let stderr = "";
  let finalResult = null;

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    const parts = (carry + chunk).split("\n");
    carry = parts.pop() ?? "";
    for (const line of parts) {
      const parsed = parseStreamLine(line, state);
      if (parsed.conversationId && parsed.conversationId !== sessionId) {
        sessionId = parsed.conversationId;
        if (!promptRecorded) {
          recordEvents(sessionId, meta, [promptEv]);
          promptRecorded = true;
        }
        onSession?.(sessionId);
      }
      if (parsed.events.length && sessionId) {
        recordEvents(sessionId, meta, parsed.events);
      }
      if (parsed.result) finalResult = parsed.result;
    }
  });

  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (c) => (stderr = (stderr + c).slice(-4000)));

  let stopped = false;
  const done = new Promise((resolve) => {
    child.on("error", (err) => resolve({ ok: false, sessionId, error: `Couldn't start Antigravity (agy): ${err.message}` }));
    child.on("close", (code) => {
      if (finalResult) {
        return resolve({
          ok: finalResult.ok,
          sessionId: finalResult.sessionId ?? sessionId,
          usage: finalResult.usage,
          error: finalResult.ok ? undefined : String(finalResult.text ?? "Antigravity stopped with an error."),
        });
      }
      if (stopped) return resolve({ ok: false, sessionId, error: "Stopped." });
      const msg = stderr.trim().split("\n").slice(-3).join(" ").slice(0, 400);
      resolve({ ok: false, sessionId, error: msg || `Antigravity ended unexpectedly (code ${code}).` });
    });
  });

  function stop() {
    if (child.exitCode !== null) return;
    stopped = true;
    if (WIN) {
      try {
        execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      } catch {}
    } else child.kill("SIGINT");
    setTimeout(() => child.exitCode === null && child.kill("SIGKILL"), 4000).unref();
  }

  return { done, stop };
}
