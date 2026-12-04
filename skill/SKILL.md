---
name: final-phase-lite
description: Open Final Phase Lite, a local AI video editing studio for the project in this folder. Supports Antigravity (agy), Claude Code, OpenCode, and Ollama; plays HyperFrames HTML compositions live without rendering; and provides a non-destructive 5-track timeline (Video, Audio, Overlays, Effects, Notes) with frame annotations (Circle, Arrow, Hand-Edit), Audio/Myinstants & GIF/Meme Overlays libraries, Thumbnail Studio, Scripts/Research, Checks, Autopilot, Styles/Kits, and GPU-accelerated FFmpeg export. Use when the user says "open Final Phase Lite", "open the editor", "open the preview", "show me the video", or wants to edit, review, or render a video.
---

# Final Phase Lite

## Open it

Start it for the folder you're working in, in the background (it keeps running while the window is open):

```bash
node "{{DIR}}/server.mjs" "<the folder you're working in>"
```

Optional flags: `--port 5000` (uses `port` for the studio and `port + 1` for the companion live preview) and `--no-open` (do not launch a browser tab automatically).

It prints its address (`http://127.0.0.1:4848` or the next free port) and opens it in the browser. If it's already open for that folder, it reuses that window. Tell the user the address in case the browser didn't open.

## While the window is open

- **Frame Notes & Annotations (`[Sent from Final Phase Lite]`):** Each note includes the exact timestamp, a screenshot of that frame, and—when the user used Circle (`C`) or Arrow (`A`)—the annotation box and matching composition elements. Open the attached frame picture before changing anything, and change only what the note asks.
- **HyperFrames Live Preview:** Keep HTML compositions as `index.html` with `data-composition-id`. The window plays them directly from disk and auto-reloads on save at the same timestamp. Do not render the whole video just to preview a code edit.
- **Non-Destructive 5-Track Timeline (`Video · Audio · Overlays · Effects · Notes`):**
  - Video edits (`keep`, `cut`, `speed`), placed audio/SFX (`sfx`), and GIF/image/PiP overlays (`overlays`) are stored in `.final-phase-lite/edl.json` with undo/redo and version snapshots (`edl-versions.json`).
  - Rendered `.mp4` files and project media (`.gif`, `.png`, `.jpg`, `.webp`, `.svg`, `.mp3`, `.wav`, `.ogg`, `.m4a`) are scanned automatically and appear in **Assets** and on the timeline.
  - Export uses FFmpeg (`-ss <start> -t <duration>`, hardware encoder auto-detection `h264_nvenc`/`h264_qsv`/`h264_amf`, `-14 LUFS` `loudnorm`, `+faststart`).
- **Studio Views:** Users can also work in **Styles** (starter kits, faceless styles, pacing presets), **Overlays** (GIF/meme search, URL import, uploads), **Voice** (mic recording, local TTS, Myinstants search, bundled/CC0 SFX), **Thumbs** (candidate frame extraction + canvas editor), **Scripts**, **Research**, and **Autopilot**.
- **Terminal Sessions:** Notes sent from the window to a terminal session continue on a copy of that conversation. If the user returns to the terminal afterwards, re-read modified files before editing.

## Close it

Stop the background command you started. Project notes, EDL, thumbnails, audio, overlays, and docs remain saved in `.final-phase-lite/` inside the project folder.
