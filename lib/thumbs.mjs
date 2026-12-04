// Local Thumbnail Studio: extracts high-action candidate frames via ffmpeg and saves 1280x720 PNGs.
import { execFile } from "node:child_process";
import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { probeVideo, resolveMediaInput } from "./analyze.mjs";
import { videoKey } from "./edl.mjs";
import { NOTES_DIR } from "./notes.mjs";

const THUMBS_DIR = "thumbs";

export async function thumbsDir(root) {
  const dir = path.join(root, NOTES_DIR, THUMBS_DIR);
  await mkdir(dir, { recursive: true });
  return dir;
}

export async function listThumbs(root) {
  const dir = path.join(root, NOTES_DIR, THUMBS_DIR);
  try {
    const files = await readdir(dir);
    const out = [];
    for (const f of files) {
      if (!/\.(png|jpe?g)$/i.test(f)) continue;
      const s = await stat(path.join(dir, f)).catch(() => null);
      if (s?.isFile()) out.push({ name: f, path: `${NOTES_DIR}/${THUMBS_DIR}/${f}`, mtime: s.mtimeMs, isFinal: f.startsWith("thumb_") });
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  } catch {
    return [];
  }
}

export function pickCandidateTimes(duration, analysis, count = 6) {
  if (!duration || duration <= 0) return [0];
  if (analysis?.windows?.length >= count) {
    // Score each window by audio peak + visual motion, then pick top spaced-out moments
    const scored = analysis.windows
      .map((w) => ({ t: (w.t0 + w.t1) / 2, score: w.maxRms + w.vdiff * 0.4 }))
      .sort((a, b) => b.score - a.score);
    const picked = [];
    const minGap = Math.max(5, duration / (count * 2));
    for (const item of scored) {
      if (picked.every((p) => Math.abs(p - item.t) >= minGap)) {
        picked.push(Math.round(item.t * 10) / 10);
        if (picked.length >= count) break;
      }
    }
    if (picked.length) return picked.sort((a, b) => a - b);
  }
  return Array.from({ length: count }, (_, i) => Math.round(((i + 0.5) / count) * duration * 10) / 10);
}

export async function extractCandidateFrames(root, relVideo, analysis, count = 6) {
  const fullPath = resolveMediaInput(root, relVideo);
  const dir = await thumbsDir(root);
  const info = analysis?.duration ? analysis : await probeVideo(fullPath);
  const times = pickCandidateTimes(info.duration, analysis, count);
  const prefix = `cand_${videoKey(relVideo).slice(-8)}`;

  const results = [];
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    const name = `${prefix}_${i + 1}.jpg`;
    const dest = path.join(dir, name);
    await new Promise((resolve) => {
      execFile(
        "ffmpeg",
        ["-hide_banner", "-loglevel", "error", "-y", "-ss", String(t), "-i", fullPath, "-frames:v", "1", "-vf", "scale=640:-1", dest],
        { timeout: 15000, windowsHide: true },
        () => resolve(),
      );
    });
    results.push({ name, time: t, path: `${NOTES_DIR}/${THUMBS_DIR}/${name}` });
  }
  return results;
}

export async function saveThumb(root, label, dataUrl) {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(String(dataUrl ?? ""));
  if (!m) return null;
  const dir = await thumbsDir(root);
  const safe = String(label || "export").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32);
  const name = `thumb_${safe}_${Date.now().toString(36)}.${m[1] === "jpeg" ? "jpg" : "png"}`;
  await writeFile(path.join(dir, name), Buffer.from(m[2], "base64"));
  return { name, path: `${NOTES_DIR}/${THUMBS_DIR}/${name}` };
}
