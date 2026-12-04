Edit the active recording into a fast-paced, funny, ready-to-upload Roblox gaming episode modeled on tight funny-moments pacing (**Target: 8–11 minutes**, strictly under 12 minutes, **1080p60**).

### Reference Style Targets
- **Zero dead air:** Cut every silence, pause, or lull longer than `0.35s`–`0.40s`, plus all loading screens, menus, AFK moments, and uneventful wandering.
- **Cut cadence:** Aim for **20–28 visual beats/cuts per minute** (something changes every **2–3 seconds** via jump-cuts, zoom-ins, reaction/meme hits, or short speed-ups).
- **Cold open hook (0:00–0:15):** Start immediately on a funny line, argument, fail, or high-stakes moment from the video (no slow intro or "hey guys welcome back"). Optionally flash a 1–2s bold title/hook card after the opening beat.
- **Speed-ups (3x–4x, used sparingly):** Only speed up short necessary travel/setup bridges with a clean `4x >>` corner badge and attenuated audio (`~0.55x`); cut boring repetition outright instead of dragging it out.
- **Keep at 1x:** Banter, arguments, chase/panic moments, close calls, fails/deaths, jumpscares, rare drops/wins, and the ending payoff.

### Step 1: Analyze & Build Tight Base EDL
1. Probe the active video with `ffprobe` (`duration`, `width`, `height`, `fps`, `audio`) and detect hardware encoder (`h264_nvenc` / `h264_qsv` / `h264_amf`, else `libx264`).
2. Scan audio energy (`astats` / `silencedetect` at `-34dB` for `>=0.35s`), visual motion (`-skip_frame nokey`), and extract evenly spaced frame contact sheets + high-activity frames so you can actually see the gameplay and dialogue moments.
3. Write a tight non-destructive EDL (`edl.json` for the active video) with contiguous `keep` / `cut` / `speed` segments targeting **8–11 minutes** total output duration.

### Step 2: Comedy, Captions, Visual Gags & Balanced Memes/SFX
Inspect high-activity frames and place short, punchy edits on the EDL (`overlays` & `sfx` tracks) or via FFmpeg/HyperFrames without cluttering the screen:
- **Subtitles / Captions (optional or key punchlines):** Bold white sans-serif with thick black outline (`2–4` words at a time, bottom-center above the YouTube progress bar), highlighting key punchlines or speaker emphasis in yellow (`#FFE600`).
- **Visual callouts & gags:**
  - Use quick punch-in zoom cuts (`1.15x–1.3x`) on funny reactions, stares, or clutch moments.
  - Use brief freeze-frame / desaturation + `bonk`/`boom`/`record-scratch` SFX on sudden fails, deaths, or betrayal moments (`0.8–1.5s` max).
  - Use clean pointer/arrow/speaker callouts or short meme/GIF overlays (`1.5–2.5s`, placed cleanly in a corner or brief cutaway—never covering active gameplay for long).
- **Consistent Audio Mix (CRITICAL — no sudden ear-bursts):**
  - Keep commentary/vocals front-and-center and steady (`~-16 LUFS` voice baseline).
  - Loudness-normalize all meme clips and SFX before mixing (`~-17 LUFS`, `LRA <= 7`) so meme hits give only a slight, punchy lift rather than blasting over dialogue.
  - Keep overall final mix tightly controlled (`I: -14 to -11 LUFS`, `LRA: 4–6 LU`, `alimiter` ceiling `-1.0 dB` / `0.89`) so listening volume stays comfortable from start to finish.

### Step 3: Render & Verify
1. Save a timeline snapshot (`V+`) before rendering, then render at **1920×1080 @ 60fps** (`yuv420p`, `aac 192k 48kHz stereo`, `-movflags +faststart`).
2. Verify the exported MP4 with `ffprobe` and `ebur128` (confirm `8–12 min` duration, `60fps`, zero dead-air gaps, and `LRA <= 7 LU` with no clipping).
3. Summarize the cuts, speed-ups, and meme/SFX placements and make sure the rendered output is ready to preview in Final Phase Studio.
