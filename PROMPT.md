Edit the active recording into a funny, cohesive, ready-to-upload Roblox gaming episode modeled on tight funny-moments pacing (**Target: 8–11 minutes**, strictly under 12 minutes, **1080p60**).

### Critical Quality Rules (Avoid "Novice Choppy Edit" Mistakes)
- **NEVER cut blind on raw `silencedetect` alone.** Always transcribe the commentary/dialogue first (e.g., via `d:\git-tools\ytb-edit-kit\.venv\Scripts\python.exe` with `faster-whisper` or `tools/transcribe.py`) so you know exact word & sentence boundaries.
- **No mid-word or mid-sentence cutoffs:** Every `keep` segment MUST start at least `0.15s` before the first word and end `0.20s`–`0.30s` after the last word of a complete thought. Add `12ms` audio fade-in/out on every cut so there are zero clicks or abrupt pops.
- **Story continuity over micro-chopping:** Do **NOT** slice gameplay into `< 1.8s` micro-clips. Keep coherent scenes/interactions continuous (`6s–25s+` per scene) so the viewer actually follows what is happening. Create the "visual beat every 2–3s" *inside* continuous scenes using zoom-ins, captions, speaker/arrow callouts, and brief meme/SFX hits—not by chopping the video into 0.6s fragments.
- **No odd or jarring speed-ups:** Never speed up (`3x–4x`) while someone is talking or mid-action. Only speed up (`2.5x–3x`) genuinely silent/non-dialogue repetitive travel or grinding (`>= 12s` raw), with a clean `3x >>` badge and attenuated audio (`~0.45x`). If a boring section adds nothing, cut it cleanly instead of speeding it up.
- **Cold open hook (0:00–0:15):** Pick 1 strong, complete funny moment/exchange from the video (no mid-sentence jump), optionally followed by a 1–2s title/stakes card, then transition cleanly into the episode's real beginning.

### Step 1: Transcribe, Analyze & Plan Story Arc
1. Probe the active video with `ffprobe` (`duration`, `width`, `height`, `fps`, `audio`) and detect hardware encoder (`h264_nvenc` / `h264_qsv` / `h264_amf`, else `libx264`).
2. Transcribe the audio track with word timestamps (`faster-whisper`, piped via `ffmpeg -vn -ac 1 -ar 16000 -f f32le -`) AND scan audio peaks / visual motion + contact sheets.
3. Map out the episode's **story beats** (Intro/Setup -> Escalation/Funny Fails -> Chaos/Climax -> Payoff/Ending) targeting **8–11 minutes** total output:
   - Trim only dead pauses (`> 0.6s` with no action), loading screens, menus, and uneventful wandering—preserving full sentences and comedic timing (`0.2s` reaction beats after punchlines!).
   - Save a clean EDL (`edl.json` for the active video) with contiguous `keep` / `cut` / `speed` segments (no `< 1.8s` keep fragments).

### Step 2: Visual Polish, Captions, Gags & Balanced Memes/SFX
Inspect frames around the kept story beats and layer clean, purposeful edits:
- **Captions on key lines/punchlines:** Bold white sans-serif with thick black outline (`2–4` words at a time, bottom-center above the YouTube progress bar), highlighting punchline words in yellow (`#FFE600`).
- **Visual callouts & gags:**
  - Smooth punch-in zoom cuts (`1.15x–1.25x`) on funny reactions, stares, or clutch moments.
  - Brief freeze-frame / desaturation + `bonk`/`boom`/`record-scratch` SFX on sudden fails or betrayals (`0.8s–1.4s` max).
  - Clean corner meme/GIF overlays (`1.5s–2.5s`) only where they amplify a specific joke—never obscuring gameplay.
- **Consistent Audio Mix (no sudden volume spikes):**
  - Keep commentary/vocals steady (`~-16 LUFS`).
  - Loudness-normalize every meme clip and SFX (`~-17 LUFS`, `LRA <= 7`) before mixing, and apply `alimiter=limit=0.89:attack=5:release=50` + final `loudnorm` (`I: -14 to -12 LUFS`, `LRA: 4–6 LU`) so listening volume stays smooth and comfortable.

### Step 3: Render & Quality Verify
1. Save a timeline snapshot (`V+`) before rendering, then render at **1920×1080 @ 60fps** (`yuv420p`, `aac 192k 48kHz stereo`, `-movflags +faststart`).
2. Verify the exported MP4 with `ffprobe` + `ebur128` (`8–12 min`, `60fps`, `LRA <= 7 LU`, no clipping) and grab frames around 3–5 cut transitions to confirm clean visuals and no cut-off speech.
3. Summarize the story beats, cuts, speed-ups, and meme/SFX placements in Final Phase Studio.
