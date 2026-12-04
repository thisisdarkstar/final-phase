import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeVideo, probeVideo } from "../lib/analyze.mjs";
import { applyRangeAction, initEdl } from "../lib/edl.mjs";
import { createStarterOverlay } from "../lib/overlays.mjs";
import { startRender } from "../lib/render.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_REPO = path.resolve(HERE, "..");

function hasFfmpeg() {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore", windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

async function waitForServer(dir, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  const infoPath = path.join(dir, ".final-phase-lite", "server.json");
  while (Date.now() < deadline) {
    try {
      const info = JSON.parse(await readFile(infoPath, "utf8"));
      if (info?.port) return info.port;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Timed out waiting for server.json");
}

test("HTTP integration: auth enforcement, SVG CSP, path traversal rejection, and EDL CRUD", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fpl-http-"));
  const child = spawn(process.execPath, [path.join(ROOT_REPO, "server.mjs"), dir, "--port", "0", "--no-open"], {
    cwd: ROOT_REPO,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let port;
  try {
    port = await waitForServer(dir);
    const base = `http://127.0.0.1:${port}`;

    const htmlRes = await fetch(`${base}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    const tokenMatch = /<meta name="lite-token" content="([^"]+)"/i.exec(html);
    assert.ok(tokenMatch?.[1]);
    const token = tokenMatch[1];

    // Token enforcement: missing token or query-string token on /api/state must 403
    assert.equal((await fetch(`${base}/api/state`)).status, 403);
    assert.equal((await fetch(`${base}/api/state?t=${token}`)).status, 403);

    // Cross-site fetch metadata header rejected even with valid token
    assert.equal(
      (await fetch(`${base}/api/state`, { headers: { "x-lite-token": token, "sec-fetch-site": "cross-site" } })).status,
      403,
    );

    const stateRes = await fetch(`${base}/api/state`, { headers: { "x-lite-token": token } });
    assert.equal(stateRes.status, 200);
    const stateJson = await stateRes.json();
    assert.equal(stateJson.settings.agyAutoApprove, true);

    // Path traversal rejections on project/EDL/render endpoints
    const post = (route, body) =>
      fetch(`${base}${route}`, {
        method: "POST",
        headers: { "x-lite-token": token, "content-type": "application/json" },
        body: JSON.stringify(body),
      });

    assert.equal((await post("/api/project/select", { video: "../outside.mp4" })).status, 400);
    assert.equal((await post("/api/edl/range", { video: "../../bad.mp4", duration: 10, start: 0, end: 2, action: "cut" })).status, 400);
    assert.equal((await post("/api/edl/overlay", { video: "clip.mp4", duration: 10, time: 1, path: "../../etc/passwd.png" })).status, 400);
    assert.equal((await post("/api/edl/sfx", { video: "clip.mp4", duration: 10, time: 1, filePath: "../../secret.wav" })).status, 400);

    // Create starter SVG overlay and check strict CSP sandbox header when served
    const stOvl = await post("/api/overlays/starter", { id: "run" });
    assert.equal(stOvl.status, 200);
    const { saved } = await stOvl.json();
    const svgRes = await fetch(`${base}/p/${saved.path}`);
    assert.equal(svgRes.status, 200);
    assert.equal(svgRes.headers.get("content-security-policy"), "default-src 'none'; sandbox");

    // Full EDL lifecycle over API: range -> overlay add/update -> sfx add -> undo -> redo -> snapshot -> revert
    const r1 = await (await post("/api/edl/range", { video: "clip.mp4", duration: 20, start: 4, end: 8, action: "speed", speed: 4, label: "Walk" })).json();
    assert.equal(r1.ok, true);
    assert.equal(r1.edl.segments.length, 3);

    const rOvl = await (await post("/api/edl/overlay", { video: "clip.mp4", duration: 20, time: 1.5, clipDuration: 3, path: saved.path, label: "RUN!!" })).json();
    assert.equal(rOvl.edl.overlays.length, 1);
    const ovlId = rOvl.edl.overlays[0].id;

    const rUpd = await (await post("/api/edl/overlay", { video: "clip.mp4", duration: 20, updateId: ovlId, position: "center", scale: 0.65, duration: 5 })).json();
    assert.equal(rUpd.edl.overlays[0].position, "center");
    assert.equal(rUpd.edl.overlays[0].scale, 0.65);
    assert.equal(rUpd.edl.overlays[0].duration, 5);

    const rSfx = await (await post("/api/edl/sfx", { video: "clip.mp4", duration: 20, time: 2, preset: "whoosh", volume: 0.8 })).json();
    assert.equal(rSfx.edl.sfx.length, 1);

    const rUndo = await (await post("/api/edl/undo", {})).json();
    assert.equal(rUndo.edl.sfx.length, 0);
    const rRedo = await (await post("/api/edl/redo", {})).json();
    assert.equal(rRedo.edl.sfx.length, 1);

    const rSnap = await (await post("/api/edl/snapshot", { label: "v1" })).json();
    assert.equal(rSnap.versions.length, 1);
  } finally {
    const exited = new Promise((resolve) => child.once("close", resolve));
    if (!child.killed) {
      if (process.platform === "win32") {
        try { execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); } catch {}
      } else child.kill("SIGTERM");
    }
    await Promise.race([exited, new Promise((r) => setTimeout(r, 1500))]);
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 12, retryDelay: 120 }); } catch {}
  }
});

test("FFmpeg pipeline integration: synthetic clip analysis + render (speed, SVG overlay, SFX, shorts 9:16)", { skip: !hasFfmpeg() }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fpl-ff-"));
  try {
    const src = path.join(dir, "demo.mp4");
    // 3s silent 640x360 clip tests silent-audio synthesis, speedups, SVG raster fallback, SFX mixing, and 9:16 crop
    execFileSync(
      "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=3:size=640x360:rate=30", "-c:v", "libx264", "-pix_fmt", "yuv420p", src],
      { windowsHide: true },
    );

    const analysis = await analyzeVideo(dir, "demo.mp4");
    assert.equal(analysis.width, 640);
    assert.equal(analysis.height, 360);
    assert.equal(analysis.heatmap.length, 120);

    const ovl = await createStarterOverlay(dir, "run");
    let edl = initEdl("demo.mp4", analysis.duration);
    edl = applyRangeAction(edl, 1.0, 2.5, "speed", 2, "Fast");
    edl.overlays.push({ id: "ov1", time: 0.2, duration: 2.0, path: ovl.path, label: "RUN!!", position: "center", kind: "image" });
    edl.sfx.push({ id: "sx1", time: 0.3, preset: "whoosh", volume: 0.9, label: "Whoosh" });

    const job = startRender({
      root: dir,
      edl,
      options: { outputName: "shorts_render.mp4", resolution: "shorts", normalizeAudio: true, speedBadge: true },
    });
    const res = await job.done;
    assert.equal(res.file, "shorts_render.mp4");

    const outInfo = await probeVideo(path.join(dir, res.file));
    assert.equal(outInfo.width, 1080);
    assert.equal(outInfo.height, 1920);
    assert.equal(outInfo.hasAudio, true);
    assert.equal(outInfo.codec, "h264");
    assert.ok(outInfo.duration > 1.8 && outInfo.duration < 2.6, `Expected compressed duration ~2.25s, got ${outInfo.duration}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
