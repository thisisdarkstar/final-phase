// Native FFmpeg EDL renderer + procedural SFX generator for Final Phase Lite.
import { spawn, execFileSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { detectEncoder } from "./analyze.mjs";
import { NOTES_DIR } from "./notes.mjs";
import { resolveSoundFile } from "./sounds.mjs";

const WIN = process.platform === "win32";

/** Built-in procedural SFX presets synthesized via FFmpeg lavfi (no external audio assets required). */
export const SFX_PRESETS = {
  whoosh: { label: "Whoosh", dur: 0.45, expr: "aevalsrc='0.45*sin(2*PI*(180+700*t/0.45)*t)*sin(PI*t/0.45)*(0.6+0.4*random(0))':s=48000:d=0.45" },
  pop: { label: "Pop", dur: 0.14, expr: "aevalsrc='0.65*sin(2*PI*(240+900*exp(-22*t))*t)*exp(-24*t)':s=48000:d=0.14" },
  ding: { label: "Ding", dur: 0.75, expr: "aevalsrc='0.45*(sin(2*PI*1046.5*t)+0.5*sin(2*PI*2093*t))*exp(-4.5*t)':s=48000:d=0.75" },
  bonk: { label: "Bonk", dur: 0.28, expr: "aevalsrc='0.7*sin(2*PI*(190*exp(-9*t)+75)*t)*exp(-10*t)':s=48000:d=0.28" },
  boom: { label: "Vine Boom", dur: 0.9, expr: "aevalsrc='0.85*tanh(2.5*sin(2*PI*(95*exp(-3.5*t)+36)*t))*exp(-3.2*t)':s=48000:d=0.9" },
  glitch: { label: "Glitch", dur: 0.25, expr: "aevalsrc='0.4*(sin(2*PI*440*t)*gt(sin(2*PI*38*t),0)+0.6*(random(1)-0.5))*exp(-5*t)':s=48000:d=0.25" },
};

/** Chains FFmpeg `atempo` filters to support any speed in [0.25, 16]. Exported for tests. */
export function atempoChain(speed) {
  let s = Math.max(0.25, Math.min(16, Number(speed) || 1));
  if (Math.abs(s - 1) < 0.01) return "";
  const parts = [];
  while (s > 2.0) {
    parts.push("atempo=2.0");
    s /= 2.0;
  }
  while (s < 0.5) {
    parts.push("atempo=0.5");
    s /= 0.5;
  }
  parts.push(`atempo=${s.toFixed(4)}`);
  return parts.join(",");
}

/** Maps a raw source timestamp to the edited output timeline (or null if inside a cut segment). Exported for tests. */
export function mapRawTimeToOutput(segments, rawTime) {
  let out = 0;
  for (const s of segments) {
    const dur = s.end - s.start;
    if (s.action === "cut") {
      if (rawTime >= s.start && rawTime <= s.end) return null;
      continue;
    }
    const spd = Math.max(0.25, Number(s.speed) || 1);
    if (rawTime >= s.start && rawTime <= s.end) {
      return out + (rawTime - s.start) / spd;
    }
    out += dur / spd;
  }
  return null;
}

function runFfmpeg(args, onSpawn) {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    onSpawn?.(child);
    let err = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (c) => (err = (err + c).slice(-2000)));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(err.trim().split(/\r?\n/).slice(-3).join(" ") || `ffmpeg exited with code ${code}`));
    });
  });
}

function encoderArgs(enc) {
  if (enc === "h264_nvenc") return ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "20", "-b:v", "0", "-maxrate", "18M", "-bufsize", "36M"];
  if (enc === "h264_qsv") return ["-c:v", "h264_qsv", "-global_quality", "21"];
  if (enc === "h264_amf") return ["-c:v", "h264_amf", "-quality", "balanced", "-qp_i", "20", "-qp_p", "20"];
  return ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20"];
}

export function startRender({ root, edl, options = {}, onProgress }) {
  let activeChild = null;
  let stopped = false;

  const stop = () => {
    stopped = true;
    if (activeChild && activeChild.exitCode === null) {
      if (WIN) {
        try {
          execFileSync("taskkill", ["/pid", String(activeChild.pid), "/T", "/F"], { stdio: "ignore" });
        } catch {}
      } else activeChild.kill("SIGINT");
    }
  };

  const done = (async () => {
    const activeSegs = (edl.segments ?? []).filter((s) => s.action !== "cut" && s.end - s.start > 0.05);
    if (!activeSegs.length) throw new Error("Nothing to render: every segment is cut.");

    const srcPath = path.join(root, ...edl.video.split("/"));
    const outName = String(options.outputName || "Episode_Render.mp4").replace(/[<>:"/\\|?*]+/g, "_");
    const finalName = outName.toLowerCase().endsWith(".mp4") ? outName : `${outName}.mp4`;
    const outPath = path.join(root, finalName);
    const workDir = path.join(root, NOTES_DIR, `render-${Date.now().toString(36)}`);
    await mkdir(workDir, { recursive: true });

    try {
      const enc = options.encoder && options.encoder !== "auto" ? options.encoder : await detectEncoder();
      const res = options.resolution || "source";
      const scaleFilter =
        res === "1080p"
          ? "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,"
          : res === "720p"
          ? "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,"
          : "";
      const fontArg = WIN ? "fontfile='C\\:/Windows/Fonts/arialbd.ttf':" : "";
      const chunks = [];

      for (let i = 0; i < activeSegs.length; i++) {
        if (stopped) throw new Error("Render stopped.");
        const s = activeSegs[i];
        const dur = s.end - s.start;
        const spd = s.action === "speed" ? Math.max(0.25, Number(s.speed) || 4) : 1;
        onProgress?.({ stage: `Encoding segment ${i + 1}/${activeSegs.length}`, pct: Math.round((i / activeSegs.length) * 80) });

        let vf = `${scaleFilter}fps=60`;
        if (Math.abs(spd - 1) >= 0.01) {
          vf = `setpts=${(1 / spd).toFixed(5)}*PTS,${vf}`;
          if (options.speedBadge !== false) {
            const label = `${spd}x >>`.replace(/:/g, "\\:");
            vf += `,drawtext=${fontArg}text='${label}':x=w-tw-32:y=28:fontsize=34:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=10`;
          }
        }
        vf += ",format=yuv420p";

        const tempo = atempoChain(spd);
        const af = tempo ? `${tempo},volume=0.7,aresample=48000` : "aresample=48000";

        const chunk = path.join(workDir, `seg_${String(i).padStart(4, "0")}.mp4`);
        chunks.push(chunk);
        const args = [
          "-hide_banner", "-loglevel", "error", "-y",
          "-ss", s.start.toFixed(3), "-t", dur.toFixed(3),
          ...(enc === "h264_nvenc" ? ["-hwaccel", "cuda"] : []),
          "-i", srcPath,
          "-vf", vf,
          "-af", af,
          ...encoderArgs(enc),
          "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
          chunk,
        ];
        await runFfmpeg(args, (c) => (activeChild = c));
      }

      if (stopped) throw new Error("Render stopped.");
      onProgress?.({ stage: "Concatenating segments", pct: 85 });

      const concatTxt = path.join(workDir, "concat.txt");
      await writeFile(concatTxt, chunks.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n"), "utf8");
      const rawJoined = path.join(workDir, "joined.mp4");
      await runFfmpeg(
        ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", concatTxt, "-c", "copy", rawJoined],
        (c) => (activeChild = c),
      );

      // Mix SFX & custom voiceover/music tracks if any mapped onto non-cut segments
      const mappedSfx = (edl.sfx ?? [])
        .map((x) => ({ ...x, outTime: mapRawTimeToOutput(edl.segments, x.time), resolvedFile: x.filePath ? path.join(root, ...x.filePath.split("/")) : resolveSoundFile(x.preset) }))
        .filter((x) => x.outTime != null && (x.resolvedFile || SFX_PRESETS[x.preset]));

      if (mappedSfx.length || options.normalizeAudio) {
        onProgress?.({ stage: "Mixing SFX & normalizing audio", pct: 92 });
        const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", rawJoined];
        const filterParts = [];
        const mixLabels = ["[0:a]"];

        for (let i = 0; i < mappedSfx.length; i++) {
          const fx = mappedSfx[i];
          const fxPath = path.join(workDir, `sfx_${i}.wav`);
          if (fx.resolvedFile) {
            await runFfmpeg(["-hide_banner", "-loglevel", "error", "-y", "-i", fx.resolvedFile, "-ar", "48000", "-ac", "2", fxPath]);
          } else {
            const preset = SFX_PRESETS[fx.preset];
            await runFfmpeg(["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", preset.expr, "-ac", "2", fxPath]);
          }
          args.push("-i", fxPath);
          const delayMs = Math.max(0, Math.round(fx.outTime * 1000));
          const vol = Math.max(0.1, Math.min(2, Number(fx.volume) || 0.9));
          filterParts.push(`[${i + 1}:a]adelay=${delayMs}|${delayMs},volume=${vol}[sfx${i}]`);
          mixLabels.push(`[sfx${i}]`);
        }

        let audioOut = "[0:a]";
        if (mappedSfx.length) {
          filterParts.push(`${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=first:normalize=0[mixed]`);
          audioOut = "[mixed]";
        }
        if (options.normalizeAudio) {
          filterParts.push(`${audioOut}loudnorm=I=-14:TP=-1.5:LRA=11[aout]`);
          audioOut = "[aout]";
        }
        args.push("-filter_complex", filterParts.join(";"), "-map", "0:v", "-map", audioOut, "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", outPath);
        await runFfmpeg(args, (c) => (activeChild = c));
      } else {
        onProgress?.({ stage: "Finalizing MP4 (faststart)", pct: 95 });
        await runFfmpeg(
          ["-hide_banner", "-loglevel", "error", "-y", "-i", rawJoined, "-c", "copy", "-movflags", "+faststart", outPath],
          (c) => (activeChild = c),
        );
      }

      onProgress?.({ stage: "Done", pct: 100 });
      return { ok: true, file: finalName, encoder: enc };
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  })();

  return { done, stop };
}
