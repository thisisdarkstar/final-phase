Edit this video into a funny, fast-paced, ready-to-upload gaming series episode (Target: 12–18 minutes, strictly under 20 minutes).

### Context
- Game: StealAnEgg Roblox (Episode 1)
- Output folder: C:\Users\demo2\Videos\stealanegg (save final render as `Episode_1.mp4`)
- Meme / SFX assets folder (if any): [MEME_SFX_FOLDER, or say "generate/source clean royalty-free SFX or text/visual overlays if none are provided"]

### Step 1: Analyze the Raw Recording
1. Probe the video with `ffprobe` (duration, resolution, fps, audio streams) and check for GPU encoding (`h264_nvenc` / `h264_qsv` / `h264_amf`).
2. Run a fast audio-energy scan (`astats` RMS per second) and keyframe visual-motion scan (`-skip_frame nokey`) plus evenly spaced frame contact sheets so you can actually see what happens across the recording.
3. Identify:
   - **Cut completely:** loading screens, menus/settings, AFK/idle pauses, dead air, and redundant mid-game grinding loops.
   - **Speed up (3x–4x):** repetitive travel, running back and forth, farming/treadmill/waiting segments. Add a clean `4x >>` indicator in the corner and lower sped-up audio volume (~0.6x–0.7x) so it isn't harsh.
   - **Keep at 1x:** intro/setup, high-action moments, close calls, fails/deaths, big wins/upgrades, funny reactions, and the ending.

### Step 2: Add Comedy, Memes, Overlays & Sound Effects
Inspect key moments visually (grab frames around high-activity timestamps) and place fitting memes, GIFs, zoom/freeze-frame gags, and SFX at the exact timestamps on the non-destructive EDL (`edl.json` — **Audio** and **Overlays** tracks):
- **Running / escaping with loot (e.g., running with an egg / chased):** fast-paced chase meme/GIF overlay (`/api/edl/overlay`) + funny running/panic SFX (`/api/edl/sfx` or bundled/CC0 sound library).
- **Endless running / treadmill / chasing someone:** *"Why are you running?"* meme clip/GIF overlay + matching audio.
- **Fails, deaths, or sudden losses:** brief freeze-frame / grayscale or zoom-in + classic fail/bonk/record-scratch SFX.
- **Big wins, rare drops, or upgrades:** hype pop-up / ding / level-up SFX.
- **Audio mixing:** normalize/duck background game audio (`-14 LUFS` `loudnorm`) when a meme SFX plays so dialogue/SFX stay clear and nothing clips.

### Step 3: Render, Check & Verify
1. Save a timeline snapshot (`V+`) before rendering, then render segments using exact duration flags (`-ss <start> -t <duration>`) at full 1080p60 (`yuv420p`, `aac 48kHz stereo`) and concatenate cleanly with `-movflags +faststart`.
2. Verify the final `Episode_1.mp4` with `ffprobe` (confirm duration is under 20 minutes and audio/video streams are intact) and run **Checks** + **Before/After Wipe** in Final Phase Lite.
3. Summarize the timeline of cuts, speed-ups, and overlay/SFX placements, and make sure the edited video is visible in Final Phase Lite for final review.