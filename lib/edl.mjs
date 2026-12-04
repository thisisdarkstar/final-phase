// Non-destructive Edit Decision List (EDL) stored per-video in <project>/.final-phase-lite/videos/<key>/edl.json.
// Segments cover [0, duration] contiguously with action: "keep" | "speed" | "cut".
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { NOTES_DIR } from "./notes.mjs";

const EDL_FILE = "edl.json";
const uid = (p = "s") => `${p}${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;

export function videoKey(relVideo) {
  const s = String(relVideo || "default");
  const slug = path.basename(s, path.extname(s)).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 28) || "video";
  const hash = createHash("sha256").update(s).digest("hex").slice(0, 8);
  return `${slug}_${hash}`;
}

export async function writeJsonAtomic(filePath, data) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${Date.now().toString(36)}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 1), "utf8");
  await rename(tmp, filePath);
}

export function initEdl(video, duration) {
  const dur = Math.max(0.1, Number(duration) || 0);
  return {
    video,
    duration: dur,
    segments: [{ id: uid(), start: 0, end: dur, action: "keep", speed: 1 }],
    sfx: [],
    overlays: [],
  };
}

export async function loadEdl(root, video = null) {
  if (video) {
    try {
      return JSON.parse(await readFile(path.join(root, NOTES_DIR, "videos", videoKey(video), EDL_FILE), "utf8"));
    } catch {}
  }
  try {
    const legacy = JSON.parse(await readFile(path.join(root, NOTES_DIR, EDL_FILE), "utf8"));
    if (!video || legacy?.video === video) return legacy;
  } catch {}
  return null;
}

export async function saveEdl(root, edl) {
  if (!edl) return null;
  if (edl.video) await writeJsonAtomic(path.join(root, NOTES_DIR, "videos", videoKey(edl.video), EDL_FILE), edl);
  await writeJsonAtomic(path.join(root, NOTES_DIR, EDL_FILE), edl);
  return edl;
}

export function effectiveDuration(edl) {
  if (!edl?.segments?.length) return 0;
  return edl.segments.reduce((acc, s) => {
    if (s.action === "cut") return acc;
    const spd = Math.max(0.25, Number(s.speed) || 1);
    return acc + (s.end - s.start) / spd;
  }, 0);
}

/** Splits/updates contiguous segments so [start, end] gets `action` and `speed`. */
export function applyRangeAction(edl, start, end, action, speed = 1, label = "") {
  const dur = edl.duration;
  const a = Math.max(0, Math.min(dur, Number(start)));
  const b = Math.max(0, Math.min(dur, Number(end)));
  if (!(b > a + 0.05)) return edl;

  const spd = action === "speed" ? Math.max(0.25, Math.min(16, Number(speed) || 4)) : action === "cut" ? 1 : 1;
  const next = [];
  let inserted = false;

  for (const s of edl.segments) {
    if (s.end <= a + 0.001 || s.start >= b - 0.001) {
      if (!inserted && s.start >= b - 0.001) {
        next.push({ id: uid(), start: a, end: b, action, speed: spd, ...(label ? { label } : {}) });
        inserted = true;
      }
      next.push(s);
      continue;
    }
    if (s.start < a - 0.01) {
      next.push({ ...s, id: uid(), end: a });
    }
    if (!inserted) {
      next.push({ id: uid(), start: a, end: b, action, speed: spd, ...(label ? { label } : {}) });
      inserted = true;
    }
    if (s.end > b + 0.01) {
      next.push({ ...s, id: uid(), start: b });
    }
  }
  if (!inserted) next.push({ id: uid(), start: a, end: b, action, speed: spd, ...(label ? { label } : {}) });

  // Merge adjacent segments with identical action & speed
  const merged = [];
  for (const s of next) {
    const prev = merged[merged.length - 1];
    if (prev && prev.action === s.action && prev.speed === s.speed && Math.abs(prev.end - s.start) < 0.02) {
      prev.end = s.end;
      if (s.label && !prev.label) prev.label = s.label;
    } else {
      merged.push({ ...s });
    }
  }
  return { ...edl, segments: merged };
}

/** Builds a tight episode EDL from `analysis.windows` ({ t0, t1, avgRms, maxRms, vdiff }). */
export function autoGenerateEdl(analysis, { targetMinutes = 15, speedFactor = 4 } = {}) {
  const { video, duration, windows } = analysis;
  if (!windows?.length) return initEdl(video, duration);

  const vds = windows.map((w) => w.vdiff).sort((a, b) => a - b);
  const rms = windows.map((w) => w.avgRms).sort((a, b) => a - b);
  const p = (arr, q) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * q)))];

  // Adaptive thresholds based on this video's own distribution
  const keepRms = Math.max(-25, p(rms, 0.85));
  const keepMaxRms = Math.max(-16, keepRms + 8);
  const keepVdiff = Math.max(60, p(vds, 0.90));
  const cutRms = Math.min(-34, p(rms, 0.40));
  const cutVdiff = Math.max(20, p(vds, 0.45));

  const cats = windows.map((w, i) => {
    // Detect static intro/loading screen at the start
    if (i < windows.length * 0.15 && w.avgRms < -38 && w.vdiff < 12) return "cut";
    if (w.t0 >= duration - 45) return "keep";
    if (w.maxRms > keepMaxRms || w.avgRms > keepRms || w.vdiff > keepVdiff) return "keep";
    if (w.avgRms < cutRms && w.vdiff < cutVdiff) return "cut";
    return "speed";
  });

  // Expand "keep" by 1 window on each side for natural context
  const keepIdx = cats.map((c, i) => (c === "keep" ? i : -1)).filter((i) => i >= 0);
  for (const i of keepIdx) {
    if (i - 1 >= 0 && cats[i - 1] !== "cut") cats[i - 1] = "keep";
    if (i + 1 < cats.length) cats[i + 1] = "keep";
  }

  let segs = [];
  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    const action = cats[i];
    const speed = action === "speed" ? speedFactor : 1;
    const prev = segs[segs.length - 1];
    if (prev && prev.action === action) prev.end = w.t1;
    else segs.push({ id: uid(), start: w.t0, end: w.t1, action, speed });
  }

  // Smooth tiny segments (< 8s)
  for (let pass = 0; pass < 3; pass++) {
    const out = [];
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (s.end - s.start < 8 && segs.length > 1) {
        if (out.length) out[out.length - 1].end = s.end;
        else segs[i + 1].start = s.start;
      } else {
        const prev = out[out.length - 1];
        if (prev && prev.action === s.action && prev.speed === s.speed) prev.end = s.end;
        else out.push({ ...s });
      }
    }
    segs = out;
  }

  // If still longer than targetMinutes, convert weakest "keep" segments in the middle to "speed"
  const edl = { video, duration, segments: segs, sfx: [], overlays: [] };
  if (effectiveDuration(edl) > targetMinutes * 60) {
    for (const s of edl.segments) {
      if (s.action === "keep" && s.start > 90 && s.end < duration - 60 && s.end - s.start > 35) {
        s.action = "speed";
        s.speed = speedFactor;
        if (effectiveDuration(edl) <= targetMinutes * 60) break;
      }
    }
  }
  return edl;
}

const VERSIONS_FILE = "edl-versions.json";

export async function loadEdlVersions(root, video = null) {
  if (video) {
    try {
      return JSON.parse(await readFile(path.join(root, NOTES_DIR, "videos", videoKey(video), VERSIONS_FILE), "utf8"));
    } catch {}
  }
  try {
    const legacy = JSON.parse(await readFile(path.join(root, NOTES_DIR, VERSIONS_FILE), "utf8"));
    if (!video) return legacy;
    return legacy.filter((v) => !v?.edl?.video || v.edl.video === video);
  } catch {
    return [];
  }
}

export async function saveEdlVersion(root, edl, label = "") {
  if (!edl) return loadEdlVersions(root);
  const versions = await loadEdlVersions(root, edl.video);
  const next = [
    { id: uid("v"), name: `V${versions.length + 1}`, label: label || "Snapshot", createdAt: Date.now(), edl },
    ...versions,
  ].slice(0, 20);
  if (edl.video) await writeJsonAtomic(path.join(root, NOTES_DIR, "videos", videoKey(edl.video), VERSIONS_FILE), next);
  await writeJsonAtomic(path.join(root, NOTES_DIR, VERSIONS_FILE), next);
  return next;
}

/** Computes a concise human-readable diff between two EDLs. */
export function edlDiff(before, after) {
  const d0 = before ? effectiveDuration(before) : after?.duration ?? 0;
  const d1 = after ? effectiveDuration(after) : 0;
  const cuts = (after?.segments ?? []).filter((s) => s.action === "cut").length;
  const speeds = (after?.segments ?? []).filter((s) => s.action === "speed").length;
  const sfx = (after?.sfx ?? []).length;
  return {
    deltaSeconds: Math.round((d1 - d0) * 10) / 10,
    effectiveSeconds: Math.round(d1 * 10) / 10,
    cuts,
    speeds,
    sfx,
  };
}
