---
name: final-phase-lite
description: Open Final Phase Studio (Lite), a local-first AI video editing studio for the project in this folder. Supports Antigravity (`agy`), Claude Code, OpenCode, and Ollama with live step/cost tracking, live HyperFrames preview, a non-destructive 5-track EDL editor (`Video · Audio · Overlays · Effects · Notes`), GPU-accelerated FFmpeg export, GIF/meme overlays, Voice & Myinstants/URL sound import, Thumbnail Studio, Scripts/Research, Styles/Kits, Checks, and Autopilot. Use when the user says "open Final Phase", "open Final Phase Lite", "open the editor", "open the preview", "show me the video", or wants to edit/review a video with AI.
---

# Final Phase Studio (Lite)

## Open it

Start it for the folder you're working in, in the background (it keeps running while the window is open):

```bash
node "{{DIR}}/server.mjs" "<the folder you're working in>"
```

It prints its address (`http://127.0.0.1:4848` or the next free port, with a companion live-preview server on `port + 1`) and opens it in the browser. Add `--port 5000` for a custom port or `--no-open` to skip opening the browser. If it's already open for that folder, it reuses that window. Tell the user the address in case the browser didn't open.

## While the window is open

- **Notes & Frame Annotations (`[Sent from Final Phase Lite]`):** Each note includes the exact timestamp, a frame picture, and—when the user circled (`C`) or pointed an arrow (`A`) at something—the annotation box and composition elements inside it. Open the picture before changing anything, and change only what the note asks.
- **Live HyperFrames Compositions:** Keep HTML compositions as `index.html` with `data-composition-id` so the window plays them live and reloads automatically whenever you save. Don't render the whole video just to preview a composition change.
- **Video Files & Non-Destructive 5-Track EDL:** For `.mp4`/`.mov`/`.webm` files, cuts, speedups (`2×`/`4×`), placed audio/SFX (`edl.sfx`), and GIF/image/PiP overlays (`edl.overlays`) are stored non-destructively in `.final-phase-lite/edl.json` across `Video · Audio · Overlays · Effects · Notes` with snapshots in `edl-versions.json`. Export uses GPU-detected FFmpeg (`h264_nvenc` / `h264_qsv` / `h264_amf` / `libx264`), `-14 LUFS` `loudnorm`, and `+faststart`.
- **Studio Views & Media Discovery:** External `.gif`/images and `.mp3`/`.wav`/`.ogg` files in the project folder are auto-scanned into **Assets**, and users can search/import sounds (bundled SFX, Myinstants, URL import, Windows TTS) in **Voice** or memes/GIFs (Imgflip, Oddbit, optional GIPHY, starter overlays, URL import) in **Overlays**, plus manage **Thumbs**, **Scripts**, **Research**, **Styles/Kits**, **Checks**, **Before/After Wipe**, and **Autopilot**.
- **Terminal Sync:** Notes sent from the window to a terminal session continue on a copy of that conversation. If the user returns to the terminal afterwards, re-read files before editing since the window's notes may have modified them.

## Close it

Stop the background command you started. Notes, EDL data, thumbnails, cached audio/overlays, and docs stay in `.final-phase-lite/` inside the project folder.
