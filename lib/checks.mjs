// Pre-export QA Checks engine (mirrors Full Version's Checks tab for video/EDL projects).
import { effectiveDuration } from "./edl.mjs";

/**
 * Runs deterministic quality checks against the active video, analysis, and EDL.
 * Returns { ok, checks: [{ id, level: "pass"|"warn"|"fail", title, detail, fixAction? }] }.
 */
export function runChecks({ video, duration, edl, analysis }) {
  const checks = [];
  if (!video || !duration) {
    return {
      ok: false,
      checks: [{ id: "no-video", level: "warn", title: "No video selected", detail: "Select a video file to run pre-export checks." }],
    };
  }

  const eff = edl?.video === video ? effectiveDuration(edl) : duration;
  const cuts = (edl?.segments ?? []).filter((s) => s.action === "cut");
  const speeds = (edl?.segments ?? []).filter((s) => s.action === "speed");

  // 1. Episode length check
  if (eff > 22 * 60) {
    checks.push({
      id: "too-long",
      level: "warn",
      title: `Episode is ${Math.round(eff / 60)}m long`,
      detail: "Over 20 minutes. Run Auto-Edit to tighten pacing into a 12–18m episode.",
      fix: { kind: "auto-edit", targetMinutes: 15, speedFactor: 4 },
    });
  } else {
    checks.push({
      id: "length-ok",
      level: "pass",
      title: `Episode length (${Math.floor(eff / 60)}m ${Math.round(eff % 60)}s)`,
      detail: "Fits comfortably under the 20-minute target.",
    });
  }

  // 2. Silent / static intro check
  if (analysis?.video === video && analysis.windows?.length) {
    const firstActive = analysis.windows.find((w) => w.avgRms > -36 || w.vdiff > 15);
    const introCut = cuts.some((c) => c.start <= 1 && c.end >= 5);
    if (firstActive && firstActive.t0 > 8 && !introCut) {
      checks.push({
        id: "dead-intro",
        level: "warn",
        title: `Dead intro detected (0:00 – ${Math.round(firstActive.t0)}s)`,
        detail: "Low audio and static visuals at the start (likely loading/menu screen).",
        fix: { kind: "cut-range", start: 0, end: firstActive.t0, label: "Dead intro" },
      });
    } else {
      checks.push({ id: "intro-ok", level: "pass", title: "Clean opening", detail: "No long static/silent intro detected." });
    }

    // 3. Audio loudness check
    const avgAll = analysis.windows.reduce((a, w) => a + w.avgRms, 0) / analysis.windows.length;
    const peakMax = Math.max(...analysis.windows.map((w) => w.maxRms));
    if (avgAll < -36 || peakMax > -0.5) {
      checks.push({
        id: "audio-levels",
        level: "warn",
        title: peakMax > -0.5 ? "Audio peaks near 0 dB (clipping risk)" : `Low average audio (${avgAll.toFixed(1)} dB)`,
        detail: "Enable -14 LUFS loudness normalization in Export for balanced YouTube audio.",
        fix: { kind: "enable-norm" },
      });
    } else {
      checks.push({ id: "audio-ok", level: "pass", title: "Audio headroom healthy", detail: `Average ${avgAll.toFixed(1)} dB, peak ${peakMax.toFixed(1)} dB.` });
    }
  } else {
    checks.push({
      id: "not-analyzed",
      level: "warn",
      title: "Video not analyzed yet",
      detail: "Run Analysis to detect dead air, loading screens, and audio peaks.",
      fix: { kind: "analyze" },
    });
  }

  // 4. Pacing / edits check
  if (!cuts.length && !speeds.length) {
    checks.push({
      id: "unedited",
      level: "warn",
      title: "No cuts or speedups applied",
      detail: "Timeline is still raw. Use In/Out + Cut/Speed or Auto-Edit.",
    });
  } else {
    checks.push({
      id: "pacing-ok",
      level: "pass",
      title: `${cuts.length} cuts, ${speeds.length} speedups`,
      detail: `${(edl?.sfx ?? []).length} SFX markers placed.`,
    });
  }

  return { ok: checks.every((c) => c.level === "pass"), checks };
}
