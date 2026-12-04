// Fast video analysis via ffprobe + ffmpeg (audio RMS + keyframe motion) cached in .final-phase-lite/analysis.json.
import { execFile, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { videoKey, writeJsonAtomic } from "./edl.mjs";
import { NOTES_DIR } from "./notes.mjs";

const ANALYSIS_FILE = "analysis.json";
export const resolveMediaInput = (root, fileOrRel) => (path.isAbsolute(fileOrRel) ? fileOrRel : path.join(root, ...String(fileOrRel).split("/")));

export function probeVideo(filePath) {
  return new Promise((resolve, reject) => {
    execFile(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate", "-of", "json", filePath],
      { encoding: "utf8", maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (err, out) => {
        if (err) return reject(new Error(`ffprobe failed: ${err.message}`));
        try {
          const j = JSON.parse(out);
          const vs = j.streams?.find((s) => s.codec_type === "video") ?? {};
          const as = j.streams?.find((s) => s.codec_type === "audio");
          let fps = 60;
          if (vs.r_frame_rate && vs.r_frame_rate.includes("/")) {
            const [a, b] = vs.r_frame_rate.split("/").map(Number);
            if (a && b) fps = Math.round((a / b) * 100) / 100;
          }
          resolve({
            duration: Number(j.format?.duration) || 0,
            size: Number(j.format?.size) || 0,
            width: vs.width || 1920,
            height: vs.height || 1080,
            fps,
            hasAudio: !!as,
            codec: vs.codec_name || "h264",
          });
        } catch (e) {
          reject(e);
        }
      },
    );
  });
}

let cachedEncoder = null;
export async function detectEncoder() {
  if (cachedEncoder) return cachedEncoder;
  for (const enc of ["h264_nvenc", "h264_qsv", "h264_amf"]) {
    const ok = await new Promise((resolve) => {
      execFile(
        "ffmpeg",
        ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=256x256:d=0.1", "-c:v", enc, "-f", "null", "-"],
        { timeout: 6000, windowsHide: true },
        (err) => resolve(!err),
      );
    });
    if (ok) return (cachedEncoder = enc);
  }
  return (cachedEncoder = "libx264");
}

export async function loadAnalysis(root, video = null) {
  if (video) {
    try {
      return JSON.parse(await readFile(path.join(root, NOTES_DIR, "videos", videoKey(video), ANALYSIS_FILE), "utf8"));
    } catch {}
  }
  try {
    const legacy = JSON.parse(await readFile(path.join(root, NOTES_DIR, ANALYSIS_FILE), "utf8"));
    if (!video || legacy?.video === video) return legacy;
  } catch {}
  return null;
}

function scanAudioRms(filePath) {
  return new Promise((resolve) => {
    const child = spawn(
      "ffmpeg",
      ["-hide_banner", "-i", filePath, "-vn", "-af", "astats=metadata=1:reset=48,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-", "-f", "null", "-"],
      { stdio: ["ignore", "pipe", "ignore"], windowsHide: true },
    );
    const perSec = new Map();
    let carry = "";
    let pts = null;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      const lines = (carry + chunk).split(/\r?\n/);
      carry = lines.pop() ?? "";
      for (const ln of lines) {
        if (ln.includes("pts_time:")) {
          pts = parseFloat(ln.split("pts_time:")[1]);
        } else if (ln.includes("RMS_level=") && Number.isFinite(pts)) {
          const val = ln.split("RMS_level=")[1].trim();
          const rms = val === "-inf" ? -90 : parseFloat(val);
          if (Number.isFinite(rms)) {
            const s = Math.floor(pts);
            let arr = perSec.get(s);
            if (!arr) perSec.set(s, (arr = []));
            arr.push(rms);
          }
        }
      }
    });
    child.on("close", () => {
      const out = new Map();
      for (const [s, arr] of perSec) out.set(s, arr.reduce((a, b) => a + b, 0) / arr.length);
      resolve(out);
    });
    child.on("error", () => resolve(new Map()));
  });
}

function scanKeyframeMotion(filePath) {
  return new Promise((resolve) => {
    const W = 160, H = 90, FRAME = W * H;
    const child = spawn(
      "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-skip_frame", "nokey", "-i", filePath, "-an", "-vf", `scale=${W}:${H},format=gray`, "-fps_mode", "passthrough", "-f", "rawvideo", "pipe:1"],
      { stdio: ["ignore", "pipe", "ignore"], windowsHide: true },
    );
    const diffs = [];
    let prev = null;
    let buf = Buffer.alloc(0);
    child.stdout.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= FRAME) {
        const cur = buf.subarray(0, FRAME);
        buf = buf.subarray(FRAME);
        if (!prev) {
          diffs.push(0);
        } else {
          let sum = 0;
          for (let i = 0; i < FRAME; i += 4) sum += Math.abs(cur[i] - prev[i]);
          diffs.push(sum / (FRAME / 4));
        }
        prev = Buffer.from(cur);
      }
    });
    child.on("close", () => resolve(diffs));
    child.on("error", () => resolve([]));
  });
}

export async function analyzeVideo(root, relVideo, onProgress, { saveToDisk = true } = {}) {
  const fullPath = resolveMediaInput(root, relVideo);
  onProgress?.({ stage: "probe", pct: 10 });
  const info = await probeVideo(fullPath);

  onProgress?.({ stage: "scan", pct: 25 });
  const [secRms, vdiffs] = await Promise.all([
    info.hasAudio ? scanAudioRms(fullPath) : Promise.resolve(new Map()),
    scanKeyframeMotion(fullPath),
  ]);
  onProgress?.({ stage: "build", pct: 90 });

  const n = Math.max(1, vdiffs.length);
  const dt = info.duration / n;
  const windows = [];
  for (let i = 0; i < n; i++) {
    const t0 = i * dt;
    const t1 = Math.min(info.duration, (i + 1) * dt);
    const s0 = Math.floor(t0);
    const s1 = Math.max(s0 + 1, Math.ceil(t1));
    let sumR = 0, cnt = 0, maxR = -90;
    for (let s = s0; s < s1; s++) {
      const r = secRms.get(s) ?? -50;
      sumR += r;
      if (r > maxR) maxR = r;
      cnt++;
    }
    windows.push({
      t0: Math.round(t0 * 100) / 100,
      t1: Math.round(t1 * 100) / 100,
      avgRms: Math.round((sumR / cnt) * 10) / 10,
      maxRms: Math.round(maxR * 10) / 10,
      vdiff: Math.round((vdiffs[i] ?? 0) * 10) / 10,
    });
  }

  // Build 120-bin normalized activity heatmap for the timeline UI
  const bins = 120;
  const heatmap = [];
  for (let b = 0; b < bins; b++) {
    const w0 = Math.floor((b / bins) * windows.length);
    const w1 = Math.max(w0 + 1, Math.floor(((b + 1) / bins) * windows.length));
    let mr = -90, mv = 0;
    for (let j = w0; j < w1; j++) {
      if (windows[j].maxRms > mr) mr = windows[j].maxRms;
      if (windows[j].vdiff > mv) mv = windows[j].vdiff;
    }
    const audioNorm = Math.max(0, Math.min(1, (mr + 45) / 35));
    const motionNorm = Math.max(0, Math.min(1, mv / 90));
    heatmap.push(Math.round(Math.max(audioNorm, motionNorm * 0.85) * 100) / 100);
  }

  const result = { video: relVideo, ...info, windows, heatmap, analyzedAt: Date.now() };
  if (saveToDisk) {
    await writeJsonAtomic(path.join(root, NOTES_DIR, "videos", videoKey(relVideo), ANALYSIS_FILE), result);
    await writeJsonAtomic(path.join(root, NOTES_DIR, ANALYSIS_FILE), result);
  }
  onProgress?.({ stage: "done", pct: 100 });
  return result;
}
