// Native FFmpeg EDL renderer: segment cutting/speed, overlays/GIF/PiP compositing, SFX/music mixing, loudnorm, and atomic MP4 export.
import { spawn, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { detectEncoder, probeVideo, resolveMediaInput } from "./analyze.mjs";
import { NOTES_DIR } from "./notes.mjs";
import { safeJoin } from "./project.mjs";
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

/** Maps a [time, time+duration] overlay span onto non-cut output timeline intervals. Exported for tests. */
export function mapOverlayInterval(segments, startRaw, durRaw) {
  const endRaw = startRaw + Math.max(0.1, Number(durRaw) || 4);
  let outCursor = 0;
  let minOut = null;
  let maxOut = null;
  for (const s of segments) {
    const segDur = s.end - s.start;
    if (s.action === "cut") continue;
    const spd = Math.max(0.25, Number(s.speed) || 1);
    const segOutDur = segDur / spd;
    const ov0 = Math.max(s.start, startRaw);
    const ov1 = Math.min(s.end, endRaw);
    if (ov1 > ov0 + 0.02) {
      const o0 = outCursor + (ov0 - s.start) / spd;
      const o1 = outCursor + (ov1 - s.start) / spd;
      minOut = minOut == null ? o0 : Math.min(minOut, o0);
      maxOut = maxOut == null ? o1 : Math.max(maxOut, o1);
    }
    outCursor += segOutDur;
  }
  return minOut != null && maxOut != null && maxOut > minOut + 0.05 ? { outStart: minOut, outEnd: maxOut } : null;
}

function runFfmpeg(args, onSpawn) {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    onSpawn?.(child);
    let err = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (c) => (err = (err + c).slice(-2500)));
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

function fontArgString() {
  if (WIN && existsSync("C:\\Windows\\Fonts\\arialbd.ttf")) return "fontfile='C\\:/Windows/Fonts/arialbd.ttf':";
  return "";
}

function overlayCoords(position, outW) {
  const pad = Math.round(outW * 0.02);
  switch (position) {
    case "top-left":
      return `${pad}:${pad}`;
    case "bottom-left":
      return `${pad}:H-h-${pad}`;
    case "bottom-right":
      return `W-w-${pad}:H-h-${pad}`;
    case "center":
      return "(W-w)/2:(H-h)/2";
    case "full":
      return "(W-w)/2:(H-h)/2";
    default:
      return `W-w-${pad}:${pad}`;
  }
}

async function svgToRasterPng(svgPath, destPng, fontArg, onSpawn) {
  const xml = await readFile(svgPath, "utf8").catch(() => "");
  const textMatch = /<text[^>]*>([^<]+)<\/text>/i.exec(xml);
  const label = (textMatch?.[1] || path.basename(svgPath, ".svg")).replace(/&amp;/g, "&").replace(/[:'\\]/g, "").trim() || "MEME";
  const bgMatch = /fill="(#[0-9a-f]{3,8})"/i.exec(xml);
  const bg = bgMatch ? bgMatch[1] : "#18181b";
  await runFfmpeg(
    [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "lavfi", "-i", `color=c=${bg}@0.92:s=480x136,format=rgba`,
      "-vf", `drawbox=x=4:y=4:w=472:h=128:color=white@0.85:t=4,drawtext=${fontArg}text='${label}':x=(w-text_w)/2:y=(h-text_h)/2:fontsize=46:fontcolor=white`,
      "-frames:v", "1", destPng,
    ],
    onSpawn,
  );
}

export function startRender({ root, edl, options = {}, onProgress }) {
  let activeChild = null;
  let stopped = false;
  const trackChild = (c) => {
    activeChild = c;
    if (stopped && c.exitCode === null) {
      if (WIN) {
        try { execFileSync("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); } catch {}
      } else c.kill("SIGINT");
    }
  };

  const stop = () => {
    stopped = true;
    if (activeChild && activeChild.exitCode === null) {
      if (WIN) {
        try {
          execFileSync("taskkill", ["/pid", String(activeChild.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
        } catch {}
      } else activeChild.kill("SIGINT");
    }
  };

  const done = (async () => {
    const activeSegs = (edl.segments ?? []).filter((s) => s.action !== "cut" && s.end - s.start > 0.05);
    if (!activeSegs.length) throw new Error("Nothing to render: every segment is cut.");

    const srcPath = resolveMediaInput(root, edl.video);
    const srcInfo = await probeVideo(srcPath);
    const rawOut = path.basename(String(options.outputName || "Episode_Render.mp4").replace(/[<>:"/\\|?*]+/g, "_")).replace(/^\.+/, "");
    const outName = rawOut || "Episode_Render";
    const finalName = outName.toLowerCase().endsWith(".mp4") ? outName : `${outName}.mp4`;
    const outDir = options.outputDir ? options.outputDir : root;
    const outPath = path.join(outDir, finalName);
    const workDir = path.join(root, NOTES_DIR, `render-${Date.now().toString(36)}`);
    const tmpOut = path.join(workDir, finalName);
    await mkdir(workDir, { recursive: true });

    try {
      const enc = options.encoder && options.encoder !== "auto" ? options.encoder : await detectEncoder();
      const res = options.resolution || "source";
      const targetW = res === "1080p" ? 1920 : res === "720p" ? 1280 : res === "shorts" ? 1080 : (srcInfo.width || 1920);
      const targetH = res === "1080p" ? 1080 : res === "720p" ? 720 : res === "shorts" ? 1920 : (srcInfo.height || 1080);
      const scaleFilter =
        res === "1080p"
          ? "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,"
          : res === "720p"
          ? "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,"
          : res === "shorts"
          ? "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,"
          : "";
      const fontArg = fontArgString();
      const chunks = [];
      let totalOutDur = 0;

      for (let i = 0; i < activeSegs.length; i++) {
        if (stopped) throw new Error("Render stopped.");
        const s = activeSegs[i];
        const dur = s.end - s.start;
        const spd = s.action === "speed" ? Math.max(0.25, Number(s.speed) || 4) : 1;
        const segOutDur = dur / spd;
        totalOutDur += segOutDur;
        onProgress?.({ stage: `Encoding segment ${i + 1}/${activeSegs.length}`, pct: Math.round((i / activeSegs.length) * 72) });

        let vf = `setpts=(PTS-STARTPTS)/${spd.toFixed(5)},${scaleFilter}fps=60`;
        if (Math.abs(spd - 1) >= 0.01 && options.speedBadge !== false) {
          const label = `${spd}x >>`.replace(/:/g, "\\:");
          vf += `,drawtext=${fontArg}text='${label}':x=w-tw-32:y=28:fontsize=34:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=10`;
        }
        vf += ",format=yuv420p";

        const chunk = path.join(workDir, `seg_${String(i).padStart(4, "0")}.mp4`);
        chunks.push(chunk);

        if (srcInfo.hasAudio) {
          const tempo = atempoChain(spd);
          const af = tempo ? `asetpts=PTS-STARTPTS,${tempo},volume=0.7,aresample=48000` : "asetpts=PTS-STARTPTS,aresample=48000";
          const args = [
            "-hide_banner", "-loglevel", "error", "-y",
            "-ss", s.start.toFixed(3), "-t", dur.toFixed(3),
            ...(enc === "h264_nvenc" ? ["-hwaccel", "cuda"] : []),
            "-i", srcPath,
            "-vf", vf,
            "-af", af,
            ...encoderArgs(enc),
            "-video_track_timescale", "60000",
            "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
            chunk,
          ];
          await runFfmpeg(args, trackChild);
        } else {
          const args = [
            "-hide_banner", "-loglevel", "error", "-y",
            "-ss", s.start.toFixed(3), "-t", dur.toFixed(3),
            ...(enc === "h264_nvenc" ? ["-hwaccel", "cuda"] : []),
            "-i", srcPath,
            "-f", "lavfi", "-t", segOutDur.toFixed(3), "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
            "-map", "0:v:0", "-map", "1:a:0",
            "-vf", vf,
            ...encoderArgs(enc),
            "-video_track_timescale", "60000",
            "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", "-shortest",
            chunk,
          ];
          await runFfmpeg(args, trackChild);
        }
      }

      if (stopped) throw new Error("Render stopped.");
      onProgress?.({ stage: "Concatenating segments", pct: 76 });

      const concatTxt = path.join(workDir, "concat.txt");
      await writeFile(concatTxt, chunks.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n"), "utf8");
      const rawJoined = path.join(workDir, "joined.mp4");
      await runFfmpeg(
        ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", concatTxt, "-c", "copy", rawJoined],
        trackChild,
      );

      // Prepare overlays (GIFs, images, PiP videos, SVG badges) mapped onto the output timeline
      const mappedOverlays = [];
      for (let i = 0; i < (edl.overlays ?? []).length; i++) {
        const o = edl.overlays[i];
        const span = mapOverlayInterval(edl.segments ?? activeSegs, Number(o.time) || 0, Number(o.duration) || 4);
        if (!span) continue;
        let absPath = safeJoin(root, String(o.path || ""));
        if (!absPath || !existsSync(absPath)) continue;
        if (/\.svg$/i.test(absPath)) {
          const rasterPng = path.join(workDir, `ovl_svg_${i}.png`);
          await svgToRasterPng(absPath, rasterPng, fontArg, trackChild);
          absPath = rasterPng;
        }
        mappedOverlays.push({ ...o, absPath, ...span });
      }

      // Map SFX & looping background music tracks
      const mappedSfx = (edl.sfx ?? [])
        .map((x) => {
          const resolvedFile = x.filePath ? safeJoin(root, x.filePath) : resolveSoundFile(x.preset);
          const isMusic = x.kind === "music" || String(x.preset || "").startsWith("music-") || (x.label && /\(loop\)/i.test(x.label));
          return { ...x, outTime: mapRawTimeToOutput(edl.segments ?? activeSegs, x.time), resolvedFile, isMusic };
        })
        .filter((x) => x.outTime != null && ((x.resolvedFile && existsSync(x.resolvedFile)) || SFX_PRESETS[x.preset]));

      if (mappedOverlays.length || mappedSfx.length || options.normalizeAudio) {
        if (stopped) throw new Error("Render stopped.");
        onProgress?.({ stage: mappedOverlays.length ? "Compositing overlays & mixing audio" : "Mixing SFX & normalizing audio", pct: 86 });
        const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", rawJoined];
        const filterParts = [];
        let inputIdx = 1;
        let vOut = "[0:v]";

        for (let i = 0; i < mappedOverlays.length; i++) {
          const ov = mappedOverlays[i];
          const isGif = /\.gif$/i.test(ov.absPath);
          const isVid = /\.(mp4|mov|webm|m4v)$/i.test(ov.absPath);
          if (isGif) args.push("-ignore_loop", "0", "-t", (ov.outEnd - ov.outStart + 0.1).toFixed(3), "-i", ov.absPath);
          else if (isVid) args.push("-stream_loop", "-1", "-t", (ov.outEnd - ov.outStart + 0.1).toFixed(3), "-i", ov.absPath);
          else args.push("-loop", "1", "-t", (ov.outEnd - ov.outStart + 0.1).toFixed(3), "-i", ov.absPath);

          const scaleRatio = ov.scale ? Math.max(0.1, Math.min(1, Number(ov.scale))) : ov.position === "center" ? 0.45 : ov.position === "full" ? 1 : 0.26;
          const maxW = Math.round(targetW * scaleRatio);
          const maxH = Math.round(targetH * (ov.position === "full" ? 1 : 0.36));
          const coords = overlayCoords(ov.position || "top-right", targetW);
          const nextV = `[vovl${i}]`;
          filterParts.push(
            `[${inputIdx}:v]setpts=PTS-STARTPTS+${ov.outStart.toFixed(3)}/TB,scale='min(${maxW},iw)':'min(${maxH},ih)':force_original_aspect_ratio=decrease,format=rgba[ov${i}]`,
          );
          filterParts.push(
            `${vOut}[ov${i}]overlay=${coords}:enable='between(t,${ov.outStart.toFixed(3)},${ov.outEnd.toFixed(3)})':eof_action=pass${nextV}`,
          );
          vOut = nextV;
          inputIdx++;
        }

        const mixLabels = [mappedSfx.length ? "[vmain]" : "[0:a]"];
        if (mappedSfx.length) {
          filterParts.push("[0:a]loudnorm=I=-16:TP=-2:LRA=9[vmain]");
        }
        for (let i = 0; i < mappedSfx.length; i++) {
          if (stopped) throw new Error("Render stopped.");
          const fx = mappedSfx[i];
          const fxPath = path.join(workDir, `sfx_${i}.wav`);
          const sfxTargetLufs = fx.isMusic ? -26 : -17;
          if (fx.resolvedFile) {
            const prepArgs = fx.isMusic
              ? ["-hide_banner", "-loglevel", "error", "-y", "-stream_loop", "-1", "-t", Math.max(1, totalOutDur - fx.outTime).toFixed(2), "-i", fx.resolvedFile, "-af", `loudnorm=I=${sfxTargetLufs}:TP=-3:LRA=7`, "-ar", "48000", "-ac", "2", fxPath]
              : ["-hide_banner", "-loglevel", "error", "-y", "-i", fx.resolvedFile, "-af", `loudnorm=I=${sfxTargetLufs}:TP=-3:LRA=7`, "-ar", "48000", "-ac", "2", fxPath];
            await runFfmpeg(prepArgs, trackChild);
          } else {
            const preset = SFX_PRESETS[fx.preset];
            await runFfmpeg(["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", preset.expr, "-af", `loudnorm=I=${sfxTargetLufs}:TP=-3:LRA=7`, "-ac", "2", fxPath], trackChild);
          }
          args.push("-i", fxPath);
          const delayMs = Math.max(0, Math.round(fx.outTime * 1000));
          const defaultVol = fx.isMusic ? 0.55 : 0.85;
          const vol = Math.max(0.05, Math.min(1.5, Number(fx.volume) || defaultVol));
          filterParts.push(`[${inputIdx}:a]adelay=${delayMs}|${delayMs},volume=${vol}[sfx${i}]`);
          mixLabels.push(`[sfx${i}]`);
          inputIdx++;
        }

        let audioOut = "[0:a]";
        if (mappedSfx.length) {
          filterParts.push(`${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=first:normalize=0,alimiter=limit=0.89:attack=5:release=50[mixed]`);
          audioOut = "[mixed]";
        }
        if (options.normalizeAudio) {
          filterParts.push(`${audioOut}loudnorm=I=-14:TP=-1.5:LRA=11[aout]`);
          audioOut = "[aout]";
        }

        args.push("-filter_complex", filterParts.join(";"), "-map", vOut, "-map", audioOut);
        if (mappedOverlays.length) args.push(...encoderArgs(enc), "-pix_fmt", "yuv420p");
        else args.push("-c:v", "copy");
        args.push("-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", tmpOut);
        await runFfmpeg(args, trackChild);
      } else {
        onProgress?.({ stage: "Finalizing MP4 (faststart)", pct: 92 });
        await runFfmpeg(
          ["-hide_banner", "-loglevel", "error", "-y", "-i", rawJoined, "-c", "copy", "-movflags", "+faststart", tmpOut],
          trackChild,
        );
      }

      if (stopped) throw new Error("Render stopped.");
      onProgress?.({ stage: "Verifying exported MP4", pct: 97 });
      const check = await probeVideo(tmpOut);
      if (!(check.duration > 0)) throw new Error("Export verification failed: zero duration output.");
      await rename(tmpOut, outPath);

      onProgress?.({ stage: "Done", pct: 100 });
      return { ok: true, file: finalName, encoder: enc };
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  })();

  return { done, stop };
}
