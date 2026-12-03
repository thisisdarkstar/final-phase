# Final Phase Studio (Lite → Full Upgrade)

A local-first, AI-assisted video editing studio that runs on your machine with **Antigravity (`agy`)**, **Claude Code**, **OpenCode**, or **Ollama** — pairing live HyperFrames composition previews and a non-destructive 5-track video editor with GPU-accelerated FFmpeg rendering.

---

## Studio UI Overview

```text
+---------------------------------------------------------------------------------------------------+
|  Final Phase  [Project / Session]   (Editor | Styles)   [Undo] [Redo] [History] [Thumbs] [Export] |
+----+------------------+----------------------------------------------------+----------------------+
|    |                  |  [Live preview] [Video v]       [Wipe] [Cap] [FS]  |  Your AI   Checks    |
| Ed |  Assets          |  +---+------------------------------------------+  |  AI: Agy | Claude    |
| Th |  - HTML Live     |  | V |                                          |  |  Model: ...          |
| Sc |  - Videos (+PiP) |  | O |         Stage / Video Player             |  |  [Before/After Wipe] |
| Re |  - GIFs (+Ovl)   |  | / |      (Circle / Arrow / Hand-Edit)        |  |                      |
| Vo |  - Audio (+Aud)  |  | X |                                          |  |  Live AI Steps,      |
| Au |                  |  +---+------------------------------------------+  |  Checklist & Cost    |
| St |  Versions (V+)   |  0:31.4 / 16:47.8  <  (>)  >  [Loop][1x][Auto-Edit]|                      |
|    |  - Diff & Revert |  [Snap][In][Out] [Cut][4x][2x][1x] [SFX v][+SFX]   |  Quick Chips:        |
|    |                  +----------------------------------------------------+  [Cut dead air] ...   |
|    |                  | Time   | 0:00    2:00    4:00    ...       16:00 |  [Ask or circle...]  |
|    |                  | Video  | [CUT][  Keep  ][ 4x ][CUT][   Keep    ] |                      |
|    |                  | Audio  | ||| |||| ||| [♪ whoosh] |||| ||||| |||| |                      |
|    |                  | Overlays| [GIF meme.gif]   (o)       [IMG pop]   |                      |
|    |                  | Effects| [⚡ 4x]   |      [⚡ 4x]     • (SFX)    |                      |
|    |                  | Notes  |   (•)                    (•)            |                      |
+----+------------------+----------------------------------------------------+----------------------+
```

---

## Key Capabilities

### 1. Multi-Provider AI Editing (`Antigravity`, `Claude Code`, `OpenCode`, `Ollama`)
- **Antigravity (`agy`)**: Discovers models via `agy models`, streams `--output-format stream-json --dangerously-skip-permissions`, tracks sessions in `.final-phase-lite/agy-sessions.json`, and mirrors live tool steps.
- **Claude Code & OpenCode**: Live step streaming, Todo/plan checklists, token/cost tracking, and zero-cost local editing with **Ollama** (`32k+` context recommended).
- **Circle, Arrow & Hand-Edit**: Pause on any frame, circle (`C`) or point an arrow (`A`) at an element, clear annotations (`×`), or switch to Pointer (`V`) to hand-edit live HyperFrames DOM elements.

### 2. Non-Destructive 5-Track Timeline (`Video · Audio · Overlays · Effects · Notes`)
- **Video**: Visualizes `keep`, `cut`, and `2×`/`4×` speed segments (`edl.json`) with click-to-select, range `In`/`Out` marking, and live EDL playback preview.
- **Audio**: Displays the per-second audio energy heatmap alongside draggable audio/music/SFX clips (`♪`).
- **Overlays**: Automatically scans project `.gif`, `.png`, `.jpg`, `.webp`, `.svg`, and secondary videos (`+ Overlay` / `+ PiP`), placing draggable clips on the timeline with live stage preview (`#ovlPreview`), plus clickable frame-mark indicators (`⭕` / `↗`).
- **Effects**: Renders speed-ramps (`⚡ 4×`), cut markers, and draggable SFX triggers (`moveId` / click-to-remove).
- **Notes**: Displays timestamped AI note pins aligned to the exact video second.
- **Snapshots & Undo/Redo**: Save version snapshots (`V+`), inspect EDL diffs (cuts, speedups, effective duration), and revert or undo/redo anytime.

### 3. Auto-Edit, Analysis & GPU-Accelerated Export
- **Analyze & Auto-Edit**: Probes video with `ffprobe`, detects hardware encoders (`h264_nvenc`, `h264_qsv`, `h264_amf`, or `libx264` fallback), scans audio RMS + keyframe visual motion, builds a 120-bin heatmap, and generates a tight rough cut (`autoGenerateEdl`).
- **FFmpeg Render Pipeline**: Renders exact `-ss <start> -t <duration>` segments, chains `atempo` filters for arbitrary speeds, mixes procedural & external/CC0 SFX, normalizes to `-14 LUFS` (`loudnorm`), and writes `+faststart` MP4s.
- **Before / After Wipe & Checks**: Automatically extracts high-action frames for `#inlineWipe` / full-screen split comparison and flags dead intros, pacing issues, or unedited timelines with one-click fixes.

### 4. Built-In Studio Views
- **Editor**: Main stage, 5-track timeline, Assets/Versions sidebar, and AI chat/checks.
- **Thumbnails**: Extracts top high-action candidate frames, renders text/badge overlays on HTML5 `<canvas>`, and saves `1280×720` PNGs.
- **Scripts & Research**: Persistent Markdown document workspace (`.final-phase-lite/scripts/`, `.final-phase-lite/research/`) with AI-ready prompt builders.
- **Voice & Sound Library**: Upload `.mp3`/`.wav`/`.ogg`, generate offline Windows `System.Speech` TTS, and search/audition 18 bundled synthesized SFX/music loops plus external CC0 sound packs (`248+` sounds).
- **Autopilot**: Scan folders and run sequential batch auto-edits/renders with live progress and stop controls.
- **Styles, Kits & Living Looks**: Browse starter HyperFrames kits, import/export `.json` kits, filter by category (`Faceless`, `Kits`, `Living Looks`, `Pacing Presets`), hover to play loop previews, watch full samples with audio, and apply directly with AI.

---

## Install & Run

### Prerequisites
- **Node.js 20+** (22.5+ recommended for live OpenCode streaming)
- **FFmpeg / FFprobe** on `PATH` (for video analysis, thumbnail extraction, and MP4 export)
- At least one AI CLI: **Antigravity (`agy`)**, **Claude Code (`claude`)**, or **OpenCode (`opencode`)**

### Quick Start
```bash
git clone https://github.com/thisisdarkstar/final-phase.git
cd final-phase
node server.mjs "<path-to-your-video-folder>"
```

Options:
- `--port 5000` — run on a custom port (default: `4848`, with companion live preview on `port + 1`)
- `--no-open` — start the server without automatically opening a browser tab

### Keyboard Shortcuts
- `Space` — Play / Pause
- `←` / `→` — Step 1 frame (`Shift + ←` / `→` jumps 1 second)
- `C` / `A` / `V` — Circle, Arrow, or Pointer (Hand-Edit) tool

---

## Architecture & Tests

- `server.mjs` — HTTP + SSE server, project watcher, hot UI reload (`ui-reload`), and `/api/*` endpoints (`/api/edl/*`, `/api/analyze`, `/api/render`, `/api/checks`, `/api/thumbs/*`, `/api/studio/*`, `/api/audio/*`, `/api/autopilot/*`, `/api/kits/*`)
- `lib/agents/` — Adapters for `antigravity.mjs`, `claude.mjs`, `opencode.mjs`, and cross-platform binary discovery (`bin.mjs`)
- `lib/edl.mjs`, `lib/analyze.mjs`, `lib/render.mjs`, `lib/checks.mjs` — Non-destructive EDL, audio/motion analysis, FFmpeg segment & SFX rendering, and automated quality checks
- `lib/project.mjs`, `lib/thumbs.mjs`, `lib/studio.mjs`, `lib/audio.mjs`, `lib/autopilot.mjs`, `lib/kits.mjs`, `lib/sounds.mjs` — Media scanning, thumbnail extraction, docs, TTS/audio, batch autopilot, kits/styles catalog, and sound library
- `public/` — Studio UI (`index.html`, `style.css`, `app.js`, `bridge.js`) and bundled OFL fonts & synthesized SFX/music (`public/assets/`)

Run the test suite:
```bash
npm test
```

---

## License & Credits

- **License:** MIT — see [LICENSE](LICENSE).
- **Live Preview Runtime:** Uses the HyperFrames runtime (Apache-2.0, HeyGen and the HyperFrames contributors); see `vendor/hyperframes/NOTICE.md` and `vendor/hyperframes/LICENSE`.
