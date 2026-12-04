// Final Phase Lite: the window. Plain JavaScript, no build step.
import { summarize } from "/lib/transcript.mjs";

const $ = (id) => document.getElementById(id);
const TOKEN = document.querySelector('meta[name="lite-token"]').content;
// The preview lives on a different loopback port, so composition scripts can't reach this document or the API.
const PREVIEW_BASE = document.querySelector('meta[name="lite-preview"]').content;

async function api(path, body) {
  const r = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { "x-lite-token": TOKEN, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return r.json().catch(() => ({ error: "No answer from the tool. Is it still running?" }));
}

// ---- icons (simple line icons) ----
const svg = (d, extra = "") => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const ICON = {
  play: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1"/><rect x="13.5" y="5" width="4" height="14" rx="1"/></svg>`,
  back: svg('<path d="M15 6l-6 6 6 6"/>'),
  fwd: svg('<path d="M9 6l6 6-6 6"/>'),
  reload: svg('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>'),
  sound: svg('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/>'),
  mute: svg('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/>'),
  run: svg('<path d="M4 17l6-5-6-5"/><path d="M12 19h8"/>'),
  write: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
  read: svg('<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="M9 13h6M9 17h6"/>'),
  look: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>'),
  skill: svg('<path d="M12 3l2.6 5.6L20 9.3l-4 4.1.9 5.6L12 16.4 7.1 19l.9-5.6-4-4.1 5.4-.7z"/>'),
  helper: svg('<circle cx="9" cy="8" r="3.5"/><path d="M3 20c.8-3.5 3.2-5.5 6-5.5s5.2 2 6 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.7.8 2.8 2.6 3.2 5.2"/>'),
  plan: svg('<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>'),
  render: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5v5l4.5-2.5z" fill="currentColor"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  wait: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
};

// ---- state ----
const S = {
  folder: "", entries: [], entryInfo: {}, videos: [], sessions: [],
  session: { id: null, title: "", events: [], lastTs: null, pinned: false },
  run: { active: null, last: null, claude: true },
  notes: [],
  source: null, // { type: "live", entry } or { type: "file", path }
  frame: null, video: null, ready: false,
  t: 0, dur: 0, fps: 30, w: 1920, h: 1080, playing: false, muted: false,
  scenes: [], clips: [],
  attach: true, waiting: false,
  expanded: new Set(),
  settings: { agent: "claude", model: null, models: [], agents: {} },
  edl: null, edlVersions: [], analysis: null, sfxPresets: [], render: { active: false, pct: 0, stage: "" },
  thumbs: [], scripts: [], research: [], audioFiles: [], overlayFiles: [], starterOverlays: [], projectOverlays: [], projectAudio: [], kits: [], externalStyles: [], autopilot: { running: false, queue: [] },
  rangeIn: null, rangeOut: null, selectedClip: null, edlPreview: true, handEdit: false,
  tool: "circle", snap: true, loop: false, rate: 1,
};

// ---- which AI ----
const AI_NAMES = { antigravity: "Antigravity", claude: "Claude", opencode: "OpenCode" };
const aiKey = () => S.session.agent ?? S.run.active?.agent ?? S.settings.agent ?? "claude";
const aiName = () => AI_NAMES[aiKey()] ?? "The AI";
const modelInfo = (id, agent = aiKey()) => (S.settings.modelsByAgent?.[agent] ?? S.settings.models).find((m) => m.id === id);
function fmtTokens(n) {
  if (!n) return "0";
  if (n < 1000) return String(n);
  if (n < 1e6) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0)}k`;
  return `${(n / 1e6).toFixed(2)}M`;
}
function fmtCost(c) {
  if (c == null) return "";
  if (c === 0) return "$0.00";
  if (c < 0.01) return "<$0.01";
  return `$${c.toFixed(2)}`;
}

// ---- helpers ----
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");
function fmt(t) {
  if (!Number.isFinite(t)) t = 0;
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, "0")}`;
}
function since(ms) {
  if (ms == null || ms < 0) ms = 0;
  const s = Math.floor(ms / 1000);
  if (s < 60) return `0:${String(s).padStart(2, "0")}`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}:${String(s % 60).padStart(2, "0")}`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}
function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString();
}
const base = (p) => String(p).split("/").pop();
function toast(text, action, onAction, ms) {
  const el = $("toast");
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button>${esc(action)}</button>` : ""}`;
  el.classList.add("show");
  if (action) el.querySelector("button").onclick = () => (onAction(), el.classList.remove("show"));
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), ms ?? (action ? 9000 : 3500));
}
function flash(text) {
  const el = $("flash");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(flash.timer);
  flash.timer = setTimeout(() => el.classList.remove("show"), 2200);
}

// ======================================================================
// The player: a HyperFrames composition played live from its files, or a video file
// ======================================================================
function control(action, extra = {}) {
  S.frame?.contentWindow?.postMessage({ source: "hf-parent", type: "control", action, ...extra }, PREVIEW_BASE);
}

function mountSource({ keepTime = true } = {}) {
  const v = $("viewer");
  v.querySelectorAll("iframe, video").forEach((n) => n.remove());
  S.frame = S.video = null;
  S.ready = false;
  S.playing = false;
  if (!keepTime) S.t = 0;
  // Where to be once the new page is ready (it starts at 0 and says so before it can seek).
  S.restoreT = S.t;
  if (!S.source) {
    $("empty").innerHTML = `<div><b>Nothing to play yet</b>When Claude makes a HyperFrames video or renders one in this folder, it shows up here by itself.</div>`;
    S.dur = 0;
    renderSources();
    renderTimeline();
    renderTransport();
    renderComposer();
    return;
  }
  $("empty").innerHTML = "";
  if (S.source.type === "live") {
    const info = S.entryInfo[S.source.entry] ?? {};
    S.w = info.width ?? 1920;
    S.h = info.height ?? 1080;
    S.dur = info.duration ?? S.dur;
    if (info.fps) S.fps = info.fps;
    const f = document.createElement("iframe");
    f.allow = "autoplay; fullscreen";
    f.title = "Live preview";
    f.src = `${PREVIEW_BASE}/p/${encPath(S.source.entry)}?live=1&v=${Date.now()}`;
    f.referrerPolicy = "no-referrer";
    v.appendChild(f);
    S.frame = f;
    fit();
  } else {
    S.scenes = [];
    S.clips = [];
    const el = document.createElement("video");
    el.src = `/p/${encPath(S.source.path)}`;
    el.preload = "auto";
    el.playsInline = true;
    el.loop = S.loop;
    el.muted = S.muted;
    el.addEventListener("loadedmetadata", () => {
      S.dur = el.duration;
      S.w = el.videoWidth;
      S.h = el.videoHeight;
      fit();
      if (S.t) el.currentTime = Math.min(S.t, el.duration - 0.01);
      renderTimeline();
      renderTime();
    });
    el.addEventListener("play", () => ((S.playing = true), renderTransport(), renderComposer(), loop()));
    el.addEventListener("pause", () => ((S.playing = false), renderTransport(), renderComposer()));
    el.addEventListener("seeked", () => ((S.t = el.currentTime), renderPlayhead(), renderTime(), renderComposer()));
    v.appendChild(el);
    S.video = el;
  }
  renderSources();
  renderTimeline();
  renderTransport();
  renderComposer();
}

/* ---- Web Audio + Placed Audio File Preview ---- */
let audioCtx = null;
const sfxLastPlayed = new Map();
const activeSfxAudios = new Set();
function stopActiveSfx() {
  for (const a of activeSfxAudios) {
    try { a.pause(); a.currentTime = 0; } catch {}
  }
  activeSfxAudios.clear();
}
function playAudioUrl(url, volume = 0.9) {
  try {
    const a = new Audio(url);
    a.volume = Math.max(0, Math.min(1, Number(volume) || 0.9));
    activeSfxAudios.add(a);
    const cleanup = () => activeSfxAudios.delete(a);
    a.addEventListener("ended", cleanup, { once: true });
    a.addEventListener("error", cleanup, { once: true });
    void a.play().catch(cleanup);
    return true;
  } catch {
    return false;
  }
}
function playSfxItem(fx) {
  if (!fx) return;
  if (typeof fx === "string") return playSfxPreset(fx);
  if (fx.filePath) return playAudioUrl(`/p/${encPath(fx.filePath)}`, fx.volume ?? 0.9);
  return playSfxPreset(fx.preset, fx.volume ?? 0.85);
}
function playSfxPreset(preset, volume = 0.85) {
  if (!preset) return;
  const item = (S.sfxPresets ?? []).find((x) => x.id === preset);
  if (item?.url) {
    if (playAudioUrl(item.url, volume)) return;
  }
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") void audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    if (preset === "pop") {
      osc.frequency.setValueAtTime(600, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.12);
      gain.gain.setValueAtTime(0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.start(now); osc.stop(now + 0.14);
    } else if (preset === "ding") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(1046.5, now);
      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc.start(now); osc.stop(now + 0.65);
    } else if (preset === "bonk") {
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.25);
      gain.gain.setValueAtTime(0.45, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.start(now); osc.stop(now + 0.28);
    } else if (preset === "boom") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(95, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.75);
      gain.gain.setValueAtTime(0.6, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
      osc.start(now); osc.stop(now + 0.85);
    } else if (preset === "glitch") {
      osc.type = "square";
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(880, now + 0.06);
      osc.frequency.setValueAtTime(220, now + 0.12);
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.start(now); osc.stop(now + 0.24);
    } else {
      osc.frequency.setValueAtTime(180, now);
      osc.frequency.exponentialRampToValueAtTime(780, now + 0.35);
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc.start(now); osc.stop(now + 0.4);
    }
  } catch {}
}

function applyEdlPlayback() {
  if (!S.video || !S.playing) return;
  if (S.edlPreview && S.edl && S.edl.video === S.source?.path) {
    const t = S.video.currentTime;
    for (const fx of S.edl.sfx ?? []) {
      if (Math.abs(t - fx.time) < 0.12 && (Date.now() - (sfxLastPlayed.get(fx.id) ?? 0)) > 1500) {
        sfxLastPlayed.set(fx.id, Date.now());
        if (!S.muted) playSfxItem(fx);
      }
    }
    const seg = S.edl.segments?.find((s) => t >= s.start - 0.05 && t < s.end);
    if (seg?.action === "cut") {
      if (seg.end >= S.dur - 0.1) (S.loop ? (S.video.currentTime = 0) : pause());
      else S.video.currentTime = Math.min(S.dur - 0.05, seg.end + 0.02);
      return;
    }
    const rate = seg?.action === "speed" ? Math.min(4, Math.max(0.25, Number(seg.speed) || 4)) : S.rate;
    if (Math.abs(S.video.playbackRate - rate) > 0.01) S.video.playbackRate = rate;
    return;
  }
  if (Math.abs(S.video.playbackRate - S.rate) > 0.01) S.video.playbackRate = S.rate;
}

function loop() {
  if (!S.video || !S.playing) return;
  applyEdlPlayback();
  S.t = S.video.currentTime;
  renderPlayhead();
  renderTime();
  renderAtTag();
  requestAnimationFrame(loop);
}

function fit() {
  if (S.frame) {
    const box = $("viewer").getBoundingClientRect();
    const s = Math.min(box.width / S.w, box.height / S.h) || 1;
    S.frame.style.width = `${S.w}px`;
    S.frame.style.height = `${S.h}px`;
    S.frame.style.transform = `translate(${(box.width - S.w * s) / 2}px, ${(box.height - S.h * s) / 2}px) scale(${s})`;
  }
  layoutMarks();
}
new ResizeObserver(fit).observe($("viewer"));

const probes = new Map();
let probeId = 0;
function probeElements(box) {
  return new Promise((resolve) => {
    const id = ++probeId;
    const timer = setTimeout(() => (probes.delete(id), resolve([])), 3000);
    probes.set(id, { resolve, timer });
    S.frame?.contentWindow?.postMessage({ source: "lite-parent", type: "probe-elements", id, box }, PREVIEW_BASE);
  });
}

window.addEventListener("message", (ev) => {
  if (!S.frame || ev.source !== S.frame.contentWindow) return;
  const d = ev.data;
  if (d?.source === "lite-preview" && d.type === "hand-edit-apply") {
    void sendNote(d.summary, { anyMoment: true });
    return;
  }
  if (d?.source === "lite-preview" && d.type === "probe-elements") {
    const p = probes.get(d.id);
    if (p) {
      clearTimeout(p.timer);
      probes.delete(d.id);
      p.resolve(Array.isArray(d.elements) ? d.elements : []);
    }
    return;
  }
  if (!d || d.source !== "hf-preview") return;
  if (d.type === "ready") {
    S.ready = true;
    const t = S.restoreT ?? S.t;
    control("set-muted", { muted: S.muted });
    control("seek", { timeSeconds: t });
    S.t = t;
    setTimeout(() => (S.restoreT = null), 400);
  } else if (d.type === "timeline") {
    if (d.durationSeconds > 0) S.dur = d.durationSeconds;
    if (d.fps > 0) S.fps = d.fps;
    S.scenes = Array.isArray(d.scenes) ? d.scenes : [];
    S.clips = Array.isArray(d.clips) ? d.clips : [];
    if (d.compositionWidth && d.compositionHeight && (d.compositionWidth !== S.w || d.compositionHeight !== S.h)) {
      S.w = d.compositionWidth;
      S.h = d.compositionHeight;
      fit();
    }
    renderTimeline();
    renderTime();
  } else if (d.type === "state") {
    if (typeof d.currentTime === "number" && !S.dragging && S.restoreT == null) S.t = d.currentTime;
    const was = S.playing;
    S.playing = !!d.isPlaying;
    renderPlayhead();
    renderTime();
    renderAtTag();
    if (was !== S.playing) {
      renderTransport();
      renderComposer();
    }
  } else if (d.type === "media-autoplay-blocked") {
    flash("Press play once more to hear the sound");
  }
});

function play() {
  clearMarks();
  if (S.video) {
    if (S.video.ended) S.video.currentTime = 0;
    void S.video.play();
  } else if (S.frame && S.ready) {
    if (S.dur && S.t >= S.dur - 0.05) control("seek", { timeSeconds: 0 });
    control("play");
  }
}
function pause() {
  if (S.video) S.video.pause();
  else if (S.frame) control("pause");
  stopActiveSfx();
  S.playing = false;
  renderTransport();
  renderComposer();
}
function seek(t, mode = "commit") {
  t = Math.max(0, Math.min(S.dur || 0, t));
  stopActiveSfx();
  // A circle belongs to the frame it was drawn on.
  if (S.marks.length && S.marksAt != null && Math.abs(t - S.marksAt) > 0.0005) clearMarks();
  S.t = t;
  if (S.video) S.video.currentTime = t;
  else if (S.frame) control("seek", { timeSeconds: t, seekMode: mode });
  renderPlayhead();
  renderTime();
  renderAtTag();
}
const step = (frames) => (pause(), seek(Math.round((S.t + frames / S.fps) * S.fps) / S.fps));

// Claude saved something: play the new version from the same moment.
let reloadTimer = null;
let lastReload = 0;
function onFilesChanged(files) {
  S.filesVersion++;
  if (!S.source || S.source.type !== "live") return;
  const dir = S.source.entry.includes("/") ? S.source.entry.slice(0, S.source.entry.lastIndexOf("/") + 1) : "";
  const mine = files.filter((f) => f.startsWith(dir) && !/\.(mp4|mov|webm|m4v)$/i.test(f));
  if (!mine.length) return;
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    lastReload = Date.now();
    mountSource();
    flash(`Updated: ${mine.slice(0, 2).map(base).join(", ")}${mine.length > 2 ? ` and ${mine.length - 2} more` : ""}`);
  }, Math.max(250, 1200 - (Date.now() - lastReload)));
}


// ======================================================================
// Circling: draw on the paused frame to show exactly what you mean
// ======================================================================
const marksCanvas = document.createElement("canvas");
marksCanvas.id = "marks";
$("viewer").appendChild(marksCanvas);
const markTools = document.createElement("div");
markTools.id = "markTools";
markTools.className = "mark-tools";
$("viewer").appendChild(markTools);
Object.assign(S, { marks: [], marksAt: null, marksSent: false, filesVersion: 0 });
let stroke = null;

// Where the picture sits inside the viewer (it's letterboxed to keep its shape).
function pictureRect() {
  const box = $("viewer").getBoundingClientRect();
  const s = Math.min(box.width / S.w, box.height / S.h) || 1;
  return { x: (box.width - S.w * s) / 2, y: (box.height - S.h * s) / 2, w: S.w * s, h: S.h * s };
}
function layoutMarks() {
  const r = pictureRect();
  const dpr = window.devicePixelRatio || 1;
  Object.assign(marksCanvas.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
  marksCanvas.width = Math.max(1, Math.round(r.w * dpr));
  marksCanvas.height = Math.max(1, Math.round(r.h * dpr));
  drawMarks();
}
/** Draws circles/arrows (either bare point arrays or { kind, points }) at any size. */
const markPts = (st) => (Array.isArray(st) ? st : Array.isArray(st?.points) ? st.points : []);
function paintStrokes(ctx, strokes, w, h, dim = false) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const lw = Math.max(3, w * 0.0045);
  for (const st of strokes) {
    const pts = markPts(st);
    if (pts.length < 2) continue;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)));
    ctx.setLineDash(dim ? [lw * 2.4, lw * 1.8] : []);
    ctx.strokeStyle = "rgba(0,0,0,0.55)";
    ctx.lineWidth = lw * 1.9;
    ctx.stroke();
    ctx.strokeStyle = dim ? "rgba(255,90,54,0.8)" : "#ff5a36";
    ctx.lineWidth = lw;
    ctx.stroke();
  }
  ctx.setLineDash([]);
}
function drawMarks() {
  const ctx = marksCanvas.getContext("2d");
  ctx.clearRect(0, 0, marksCanvas.width, marksCanvas.height);
  paintStrokes(ctx, stroke ? [...S.marks, stroke] : S.marks, marksCanvas.width, marksCanvas.height, S.marksSent);
  const v = $("viewer");
  v.classList.toggle("has-source", !!S.source && S.dur > 0);
  v.classList.toggle("can-draw", !!S.source && S.dur > 0 && !S.playing);
  renderMarkTools();
}
function renderMarkTools() {
  if (!S.source || !S.dur || S.playing) return void (markTools.innerHTML = "");
  markTools.innerHTML = S.marks.length
    ? `<span class="dotm"></span><span>${S.marksSent ? "Your circle, sent with the note" : "Circled. Now say what to change"}</span><button type="button" class="link" id="clearMarks">${S.marksSent ? "Hide" : "Clear"}</button>`
    : `<span>Draw on the picture to circle what you mean</span>`;
  $("clearMarks")?.addEventListener("click", clearMarks);
}
function clearMarks() {
  if (!S.marks.length && !stroke) return;
  S.marks = [];
  S.marksAt = null;
  S.marksSent = false;
  stroke = null;
  drawMarks();
  renderComposer();
}
function showMarks(marks, t) {
  S.marks = marks;
  S.marksAt = t;
  S.marksSent = true;
  drawMarks();
}
const toPoint = (e) => {
  const r = marksCanvas.getBoundingClientRect();
  const c = (v) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000;
  return [c((e.clientX - r.left) / r.width), c((e.clientY - r.top) / r.height)];
};
marksCanvas.addEventListener("pointerdown", (e) => {
  if (!S.source || !S.dur) return;
  if (S.playing) return pause(); // a click on the playing video pauses it
  if (S.marksSent) S.marks = [];
  S.marksSent = false;
  S.marksAt = S.t;
  stroke = { kind: S.tool === "arrow" ? "arrow" : "circle", points: [toPoint(e)] };
  marksCanvas.setPointerCapture(e.pointerId);
  drawMarks();
});
marksCanvas.addEventListener("pointermove", (e) => {
  if (!stroke) return;
  if (stroke.kind === "arrow") {
    const [x0, y0] = stroke.points[0];
    const [x1, y1] = toPoint(e);
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 0.001;
    const ux = dx / len, uy = dy / len;
    const ah = Math.min(0.04, len * 0.35);
    const ax1 = x1 - ah * (ux * 0.85 - uy * 0.5), ay1 = y1 - ah * (uy * 0.85 + ux * 0.5);
    const ax2 = x1 - ah * (ux * 0.85 + uy * 0.5), ay2 = y1 - ah * (uy * 0.85 - ux * 0.5);
    stroke.points = [[x0, y0], [x1, y1], [ax1, ay1], [x1, y1], [ax2, ay2]];
  } else if (stroke.points.length < 600) {
    stroke.points.push(toPoint(e));
  }
  drawMarks();
});
function endStroke() {
  if (!stroke) return;
  const s = stroke;
  stroke = null;
  // A click instead of a drag: a small circle around that spot.
  const [x0, y0] = s.points[0];
  const moved = s.points.some(([x, y]) => Math.abs(x - x0) * S.w > 6 || Math.abs(y - y0) * S.h > 6);
  if (!moved) {
    const r = 0.05;
    s.kind = "circle";
    s.points = Array.from({ length: 41 }, (_, i) => [x0 + (r * S.h / S.w) * Math.cos((i / 40) * 2 * Math.PI), y0 + r * Math.sin((i / 40) * 2 * Math.PI)]);
  }
  S.marks.push(s);
  drawMarks();
  renderComposer();
  prefetchFrame();
  $("input").focus({ preventScroll: true });
}
marksCanvas.addEventListener("pointerup", endStroke);
marksCanvas.addEventListener("pointercancel", endStroke);

// The exact frame, as HyperFrames renders it, asked for as soon as you circle (it takes a few seconds).
const frameCache = new Map();
function prefetchFrame() {
  if (S.source?.type !== "live" || !S.dur) return null;
  const time = Math.round(S.t * 1000) / 1000;
  const key = `${S.source.entry}|${time}|${S.filesVersion}`;
  if (!frameCache.has(key)) frameCache.set(key, api("/api/frame", { entry: S.source.entry, time }).then((r) => r.picture ?? null).catch(() => null));
  return frameCache.get(key);
}
const loadImage = (src) =>
  new Promise((resolve) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => resolve(null);
    i.src = src;
  });
/** The frame you paused on with your circle drawn on it, as a JPEG data URL. */
async function composePicture() {
  let img = null;
  let w = 0;
  let h = 0;
  if (S.source.type === "file") {
    if (!S.video?.videoWidth) return null;
    img = S.video;
    w = S.video.videoWidth;
    h = S.video.videoHeight;
  } else {
    const p = await prefetchFrame();
    img = p ? await loadImage(`/p/${encPath(p)}`) : null;
    if (!img) return null;
    w = img.naturalWidth;
    h = img.naturalHeight;
  }
  const scale = Math.min(1, 1600 / w);
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0, c.width, c.height);
  paintStrokes(ctx, S.marks, c.width, c.height);
  try {
    return c.toDataURL("image/jpeg", 0.88);
  } catch {
    return null;
  }
}
/** The circle's box in the video's own pixels. */
function marksBox() {
  if (!S.marks.length) return null;
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const st of S.marks) for (const [x, y] of markPts(st)) (x0 = Math.min(x0, x)), (y0 = Math.min(y0, y)), (x1 = Math.max(x1, x)), (y1 = Math.max(y1, y));
  return { x: Math.round(x0 * S.w), y: Math.round(y0 * S.h), w: Math.round((x1 - x0) * S.w), h: Math.round((y1 - y0) * S.h), fw: S.w, fh: S.h };
}
/** What's inside the circle in a live preview: asked of the isolated iframe, which sees its own unscaled DOM. */
async function insideCircle(box) {
  if (!S.frame || !box) return [];
  return probeElements(box);
}

// ======================================================================
// Rendering the screen
// ======================================================================
function renderSources() {
  const el = $("sources");
  const parts = [];
  if (S.entries.length) {
    const on = S.source?.type === "live";
    if (S.entries.length === 1) parts.push(`<button class="chip ${on ? "on" : ""}" data-live="${esc(S.entries[0])}">Live preview</button>`);
    else
      parts.push(
        `<label class="chip ${on ? "on" : ""}">Live: <select id="entryPick">${S.entries
          .map((e) => `<option value="${esc(e)}" ${on && S.source.entry === e ? "selected" : ""}>${esc(e.replace(/\/?index\.html$/, "") || "this folder")}</option>`)
          .join("")}</select></label>`,
      );
  }
  if (S.videos.length) {
    const on = S.source?.type === "file";
    parts.push(
      `<label class="chip ${on ? "on" : ""}">${on ? "" : "Renders: "}<select id="videoPick">${on ? "" : `<option value="">${S.videos.length} file${S.videos.length > 1 ? "s" : ""}</option>`}${S.videos
        .map((v) => `<option value="${esc(v.path)}" ${on && S.source.path === v.path ? "selected" : ""}>${esc(v.path)} · ${ago(v.mtime)}</option>`)
        .join("")}</select></label>`,
    );
  }
  el.innerHTML = parts.join("");
  el.querySelector("[data-live]")?.addEventListener("click", (e) => setSource({ type: "live", entry: e.currentTarget.dataset.live }));
  $("entryPick")?.addEventListener("change", (e) => setSource({ type: "live", entry: e.target.value }));
  $("videoPick")?.addEventListener("change", (e) => e.target.value && setSource({ type: "file", path: e.target.value }));
  enhanceAllSelects();
}

function setSource(src) {
  pause();
  S.source = src;
  S.t = 0;
  S.dur = 0;
  mountSource({ keepTime: false });
  renderChat();
  if (src?.type === "file" && src.path && S.edl?.video !== src.path) {
    void api("/api/project/select", { video: src.path });
  }
}

function renderTransport() {
  drawMarks();
  $("playBtn").innerHTML = S.playing ? ICON.pause : ICON.play;
  $("muteBtn").innerHTML = S.muted ? ICON.mute : ICON.sound;
  renderTime();
}
function renderTime() {
  $("timeText").innerHTML = `${fmt(S.t)} <span>/ ${fmt(S.dur)}</span>`;
}
function pct(t) {
  return S.dur > 0 ? `${Math.max(0, Math.min(100, (t / S.dur) * 100))}%` : "0%";
}
function renderOverlayPreview() {
  const box = $("ovlPreview");
  if (!box) return;
  if (S.source?.type !== "file" || !S.edl || S.edl.video !== S.source.path) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  const active = (S.edl.overlays ?? []).filter((o) => S.t >= o.time && S.t <= o.time + (o.duration || 4));
  if (!active.length) {
    box.hidden = true;
    if (box.dataset.key) { box.innerHTML = ""; box.dataset.key = ""; }
    return;
  }
  const lead = active[0];
  const pos = lead.position || "top-right";
  const key = `${active.map((o) => o.id).join(",")}:${pos}:${lead.scale || ""}`;
  box.hidden = false;
  box.className = `ovl-preview pos-${pos}`;
  box.style.maxWidth = lead.scale ? `${Math.round(lead.scale * 100)}%` : "";
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.innerHTML = active
    .map((o) => o.kind === "video"
      ? `<video src="/p/${encPath(o.path)}" autoplay muted loop playsinline></video>`
      : `<img src="/p/${encPath(o.path)}" alt="${esc(o.label)}" />`)
    .join("");
}
function renderPlayhead() {
  $("playhead").style.left = pct(S.t);
  $("playhead").style.display = S.dur > 0 ? "block" : "none";
  if (S.source?.type === "live") {
    document.querySelectorAll(".block[data-start]").forEach((b) => {
      const a = Number(b.dataset.start);
      b.classList.toggle("here", S.t >= a && S.t < a + Number(b.dataset.dur));
    });
  }
  renderOverlayPreview();
}

function renderTimeline() {
  const dur = S.dur || 0;
  // Ruler
  const stepOptions = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  const tick = stepOptions.find((s) => dur / s <= 12) ?? 600;
  let ruler = "";
  if (dur > 0) {
    for (let t = 0; t < dur; t += tick) {
      const edge = t / dur > 0.9 ? ' class="edge-right"' : "";
      ruler += `<span${edge} style="left:${pct(t)}">${fmt(t).replace(/\.0$/, "")}</span>`;
    }
  }
  $("ruler").innerHTML = ruler;

  // Lanes: the scenes, then what's in them, as the composition itself describes it.
  const lanes = [];
  const block = (c, label) =>
    `<div class="block" data-start="${c.start}" data-dur="${c.duration}" style="left:${pct(c.start)};width:calc(${pct(c.duration)} - 2px)" title="${esc(label)} · ${fmt(c.start)}–${fmt(c.start + c.duration)}">${esc(label)}</div>`;
  if (S.source?.type === "live") {
    if (S.scenes.length) lanes.push(`<div class="lane scenes">${S.scenes.map((s) => block(s, s.label || s.id)).join("")}</div>`);
    const byTrack = new Map();
    for (const c of S.clips) {
      if (!(c.duration > 0)) continue;
      const k = c.track ?? 0;
      if (!byTrack.has(k)) byTrack.set(k, []);
      byTrack.get(k).push(c);
    }
    const tracks = [...byTrack.keys()].sort((a, b) => a - b).slice(0, S.scenes.length ? 3 : 4);
    for (const k of tracks) lanes.push(`<div class="lane">${byTrack.get(k).map((c) => block(c, c.label || c.id || c.tagName)).join("")}</div>`);
  } else if (S.source?.type === "file" && dur > 0) {
    const heat = S.analysis?.video === S.source.path && S.analysis.heatmap?.length
      ? `<div class="heatmap">${S.analysis.heatmap.map((v) => `<i style="height:${Math.max(8, Math.round(v * 100))}%"></i>`).join("")}</div>`
      : "";
    const segs = S.edl?.video === S.source.path && S.edl.segments?.length
      ? S.edl.segments
      : [{ start: 0, end: dur, action: "keep", speed: 1 }];
    const edlHtml = `<div class="edl-track">${segs.map((s) => {
      const w = ((s.end - s.start) / dur) * 100;
      const l = (s.start / dur) * 100;
      const lbl = s.action === "cut" ? "CUT" : s.action === "speed" ? `${s.speed}×` : "";
      return `<div class="edl-seg ${s.action}" data-s="${s.start}" data-e="${s.end}" style="left:${l}%;width:${w}%" title="${s.action.toUpperCase()} ${fmt(s.start)}–${fmt(s.end)} (click to select)">${w > 3 ? lbl : ""}</div>`;
    }).join("")}</div>`;
    const rangeHtml = S.rangeIn != null && S.rangeOut != null && S.rangeOut > S.rangeIn
      ? `<div class="range-sel" style="left:${pct(S.rangeIn)};width:${pct(S.rangeOut - S.rangeIn)}"></div>`
      : "";
    const sfxList = S.edl?.video === S.source.path ? S.edl.sfx ?? [] : [];
    const audioClipsHtml = sfxList
      .map((x) => {
        const w = x.filePath || String(x.preset || "").startsWith("pack:") ? Math.max(2, dur * 0.025) : Math.max(1.2, dur * 0.015);
        return `<div class="tl-aud-clip ${S.selectedClip?.kind === "sfx" && S.selectedClip.id === x.id ? "selected" : ""}" data-aud="${x.id}" data-t="${x.time}" style="left:${pct(x.time)};width:${pct(Math.min(dur - x.time, w))}" title="Audio: ${esc(x.label)} @ ${fmt(x.time)} (click to inspect/play · drag to move · right-click or × to remove)"><span>♪ ${esc(x.label)}</span><button type="button" class="clip-del" data-del-aud="${x.id}" title="Remove audio">×</button></div>`;
      })
      .join("");
    const ovlList = S.edl?.video === S.source.path ? S.edl.overlays ?? [] : [];
    const ovlClipsHtml = ovlList
      .map((o) => {
        const ico = o.kind === "gif" ? "GIF" : o.kind === "video" ? "PiP" : "IMG";
        return `<div class="tl-ovl-clip ${S.selectedClip?.kind === "overlay" && S.selectedClip.id === o.id ? "selected" : ""}" data-ovl-clip="${o.id}" data-t="${o.time}" style="left:${pct(o.time)};width:${pct(Math.min(dur - o.time, o.duration || 4))}" title="${ico}: ${esc(o.label)} @ ${fmt(o.time)} (click to inspect · drag to move · right-click or × to remove)"><span>${ico}</span><span class="clip-lbl">${esc(o.label)}</span><button type="button" class="clip-del" data-del-ovl="${o.id}" title="Remove overlay">×</button></div>`;
      })
      .join("");
    const key = sourceKey();
    const overlayHtml = S.notes
      .filter((n) => n.time != null && n.source === key && n.marks?.length && n.time <= dur + 0.5)
      .map((n) => {
        const first = n.marks[0];
        const isArrow = first?.kind === "arrow" || (Array.isArray(first) && first.length === 5);
        return `<div class="tl-ovl" data-ovl="${n.id}" style="left:${pct(n.time)}" title="Overlay @ ${fmt(n.time)}: ${esc(n.text)}">${isArrow ? "↗" : "⭕"}</div>`;
      })
      .join("");
    const fxHtml = segs
      .filter((s) => s.action === "speed" || s.action === "cut")
      .map((s) => {
        const w = ((s.end - s.start) / dur) * 100;
        const l = (s.start / dur) * 100;
        return s.action === "speed"
          ? `<div class="tl-fx speed" style="left:${l}%;width:${w}%">${w > 3.5 ? `⚡ ${s.speed}×` : ""}</div>`
          : `<div class="tl-fx cut" style="left:${l}%"></div>`;
      })
      .join("");
    const sfxHtml = sfxList
      .map((x) => `<div class="sfx-pin" data-sfx="${x.id}" data-t="${x.time}" style="left:${pct(x.time)}" title="SFX: ${esc(x.label)} @ ${fmt(x.time)} (click to audition · drag to move · right-click to remove)"></div>`)
      .join("");
    // 5 aligned tracks matching .tl-labels: Video, Audio, Overlays, Effects, Notes
    lanes.push(`<div class="lane scenes" style="position:relative">${edlHtml}${rangeHtml}</div>`);
    lanes.push(`<div class="lane" style="position:relative">${heat}${audioClipsHtml}</div>`);
    lanes.push(`<div class="lane" style="position:relative">${ovlClipsHtml}${overlayHtml}</div>`);
    lanes.push(`<div class="lane" style="position:relative">${fxHtml}${sfxHtml}</div>`);
    lanes.push(`<div class="lane" style="position:relative"></div>`);
  }
  $("lanes").innerHTML = lanes.join("");
  $("tlLabels").style.display = S.source?.type === "file" ? "flex" : "none";
  $("lanes").querySelectorAll(".tl-ovl").forEach((el) =>
    el.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      const n = S.notes.find((x) => x.id === el.dataset.ovl);
      if (n) {
        pause();
        seek(n.time);
        if (n.marks?.length) showMarks(n.marks, n.time);
      }
    }),
  );
  $("lanes").querySelectorAll(".edl-seg").forEach((el) =>
    el.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      S.rangeIn = Number(el.dataset.s);
      S.rangeOut = Number(el.dataset.e);
      const r = $("timeline").getBoundingClientRect();
      const clickedTime = Math.max(S.rangeIn, Math.min(S.rangeOut, ((e.clientX - r.left) / r.width) * (S.dur || 0)));
      seek(Number.isFinite(clickedTime) ? clickedTime : S.rangeIn);
      renderTimeline();
    }),
  );
  const removeClip = async (endpoint, id, label = "clip") => {
    await api(endpoint, { removeId: id });
    toast(`Removed ${label}`, "Undo", () => void api("/api/edl/undo", {}), 5000);
  };
  $("lanes").querySelectorAll("[data-del-aud]").forEach((b) =>
    b.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      void removeClip("/api/edl/sfx", b.dataset.delAud, "audio clip");
    }),
  );
  $("lanes").querySelectorAll("[data-del-ovl]").forEach((b) =>
    b.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      void removeClip("/api/edl/overlay", b.dataset.delOvl, "overlay");
    }),
  );
  const bindDrag = (sel, endpoint, attr, kind) => {
    $("lanes").querySelectorAll(sel).forEach((el) => {
      el.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        void removeClip(endpoint, el.dataset[attr], kind);
      });
      el.addEventListener("pointerdown", (e) => {
        if (e.button === 2 || e.target.closest?.(".clip-del")) return;
        e.stopPropagation();
        const tlRect = $("timeline").getBoundingClientRect();
        const startX = e.clientX;
        let moved = false;
        el.setPointerCapture(e.pointerId);
        const onMove = (ev) => {
          if (!moved && Math.abs(ev.clientX - startX) > 4) {
            moved = true;
            el.classList.add("dragging");
          }
          if (!moved || !S.dur) return;
          const t = Math.max(0, Math.min(S.dur, ((ev.clientX - tlRect.left) / tlRect.width) * S.dur));
          el.style.left = `${(t / S.dur) * 100}%`;
        };
        const onUp = (ev) => {
          el.removeEventListener("pointermove", onMove);
          el.removeEventListener("pointerup", onUp);
          el.removeEventListener("pointercancel", onUp);
          el.classList.remove("dragging");
          const id = el.dataset[attr];
          if (moved && S.dur) {
            const t = Math.max(0, Math.min(S.dur, ((ev.clientX - tlRect.left) / tlRect.width) * S.dur));
            void api(endpoint, { moveId: id, time: t });
          } else {
            S.selectedClip = { kind: endpoint === "/api/edl/overlay" ? "overlay" : "sfx", id };
            const t = Number(el.dataset.t);
            if (Number.isFinite(t)) {
              pause();
              seek(t);
            }
            if (endpoint === "/api/edl/sfx") {
              const fx = (S.edl?.sfx ?? []).find((x) => x.id === id);
              if (fx && !S.muted) playSfxItem(fx);
            }
            renderTimeline();
          }
        };
        el.addEventListener("pointermove", onMove);
        el.addEventListener("pointerup", onUp);
        el.addEventListener("pointercancel", onUp);
      });
    });
  };
  bindDrag(".sfx-pin", "/api/edl/sfx", "sfx", "SFX");
  bindDrag(".tl-aud-clip", "/api/edl/sfx", "aud", "audio clip");
  bindDrag(".tl-ovl-clip", "/api/edl/overlay", "ovlClip", "overlay");
  renderEdlBar();
  renderClipInspector();
  renderPins();
  renderPlayhead();
}

function renderClipInspector() {
  const box = $("clipInspector");
  if (!box) return;
  if (S.source?.type !== "file" || !S.selectedClip || S.edl?.video !== S.source.path) {
    box.hidden = true;
    return;
  }
  if (S.selectedClip.kind === "overlay") {
    const ov = (S.edl.overlays ?? []).find((o) => o.id === S.selectedClip.id);
    if (!ov) {
      S.selectedClip = null;
      box.hidden = true;
      return;
    }
    const posOpts = [
      ["top-right", "Top Right"],
      ["top-left", "Top Left"],
      ["bottom-right", "Bottom Right"],
      ["bottom-left", "Bottom Left"],
      ["center", "Center"],
      ["full", "Full Screen"],
    ];
    box.hidden = false;
    box.innerHTML = `<b>Overlay: ${esc(ov.label)}</b>
      <label>Start(s) <input type="number" step="0.5" min="0" id="ciStart" value="${ov.time.toFixed(1)}" /></label>
      <label>Dur(s) <input type="number" step="0.5" min="0.5" max="120" id="ciDur" value="${(ov.duration || 4).toFixed(1)}" /></label>
      <label>Pos <select id="ciPos">${posOpts.map(([v, l]) => `<option value="${v}" ${(ov.position || "top-right") === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label>Scale <input type="range" min="15" max="100" id="ciScale" value="${Math.round((ov.scale || 0.26) * 100)}" /></label>
      <span class="spacer"></span>
      <button type="button" class="btn ghost sm danger" id="ciDelBtn">Delete</button>
      <button type="button" class="icon-btn" id="ciCloseBtn" title="Close">✕</button>`;
    enhanceAllSelects();
    const saveOvl = () =>
      void api("/api/edl/overlay", {
        updateId: ov.id,
        time: Number($("ciStart").value),
        duration: Number($("ciDur").value),
        position: $("ciPos").value,
        scale: Number($("ciScale").value) / 100,
      });
    $("ciStart")?.addEventListener("change", saveOvl);
    $("ciDur")?.addEventListener("change", saveOvl);
    $("ciPos")?.addEventListener("change", saveOvl);
    $("ciScale")?.addEventListener("change", saveOvl);
    $("ciDelBtn")?.addEventListener("click", () => {
      S.selectedClip = null;
      void api("/api/edl/overlay", { removeId: ov.id });
    });
    $("ciCloseBtn")?.addEventListener("click", () => ((S.selectedClip = null), renderClipInspector(), renderTimeline()));
    return;
  }
  const fx = (S.edl.sfx ?? []).find((x) => x.id === S.selectedClip.id);
  if (!fx) {
    S.selectedClip = null;
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.innerHTML = `<b>Audio: ${esc(fx.label)}</b>
    <label>Start(s) <input type="number" step="0.2" min="0" id="ciStart" value="${fx.time.toFixed(1)}" /></label>
    <label>Vol <input type="range" min="10" max="150" id="ciVol" value="${Math.round((fx.volume ?? 0.9) * 100)}" /></label>
    <button type="button" class="btn ghost sm" id="ciPlayBtn">▶ Preview</button>
    <span class="spacer"></span>
    <button type="button" class="btn ghost sm danger" id="ciDelBtn">Delete</button>
    <button type="button" class="icon-btn" id="ciCloseBtn" title="Close">✕</button>`;
  const saveFx = () => void api("/api/edl/sfx", { updateId: fx.id, time: Number($("ciStart").value), volume: Number($("ciVol").value) / 100 });
  $("ciStart")?.addEventListener("change", saveFx);
  $("ciVol")?.addEventListener("change", saveFx);
  $("ciPlayBtn")?.addEventListener("click", () => playSfxItem(fx));
  $("ciDelBtn")?.addEventListener("click", () => {
    S.selectedClip = null;
    void api("/api/edl/sfx", { removeId: fx.id });
  });
  $("ciCloseBtn")?.addEventListener("click", () => ((S.selectedClip = null), renderClipInspector(), renderTimeline()));
}

function renderEdlBar() {
  const isFile = S.source?.type === "file";
  $("editBar").style.display = isFile ? "flex" : "none";
  $("autoEditBtn").style.display = isFile ? "" : "none";
  $("handEditBtn").style.display = S.source?.type === "live" ? "" : "none";
  const sumEl = $("edlSummary");
  if (isFile && S.edl?.video === S.source?.path && S.edl.segments?.length) {
    const eff = S.edl.segments.reduce((a, s) => (s.action === "cut" ? a : a + (s.end - s.start) / (s.speed || 1)), 0);
    sumEl.textContent = `Edited: ${fmt(eff).replace(/\.0$/, "")}`;
  } else {
    sumEl.textContent = "";
  }
  const rt = $("rangeText");
  if (S.rangeIn != null && S.rangeOut != null && S.rangeOut > S.rangeIn) {
    rt.textContent = `${fmt(S.rangeIn).replace(/\.0$/, "")}–${fmt(S.rangeOut).replace(/\.0$/, "")}`;
  } else if (S.rangeIn != null) {
    rt.textContent = `In: ${fmt(S.rangeIn).replace(/\.0$/, "")}`;
  } else {
    rt.textContent = "No range";
  }
}

function sourceKey() {
  return S.source ? (S.source.type === "live" ? "live" : S.source.path) : null;
}
function renderPins() {
  const key = sourceKey();
  const pins = S.notes.filter((n) => n.time != null && n.source === key && (key !== "live" || n.entry === S.source.entry) && n.time <= (S.dur || 0) + 0.5);
  $("pins").innerHTML = pins
    .map((n) => `<div class="pin ${n.status === "done" ? "done" : n.status === "queued" || n.status === "preparing" ? "waiting" : ""}" data-note="${n.id}" style="left:${pct(n.time)}" title="${esc(fmt(n.time))}: ${esc(n.text)}"></div>`)
    .join("");
  $("pins").querySelectorAll(".pin").forEach((p) =>
    p.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      const n = S.notes.find((x) => x.id === p.dataset.note);
      if (n) {
        pause();
        seek(n.time);
        if (n.marks?.length) showMarks(n.marks, n.time);
        document.querySelector(`[data-msg="${n.id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    }),
  );
}

// Click or drag on the timeline to move through the video.
(() => {
  const tl = $("timeline");
  const at = (e) => {
    const r = tl.getBoundingClientRect();
    return ((e.clientX - r.left) / r.width) * (S.dur || 0);
  };
  tl.addEventListener("pointerdown", (e) => {
    if (!S.dur) return;
    pause();
    S.dragging = true;
    tl.setPointerCapture(e.pointerId);
    seek(at(e), "drag");
  });
  tl.addEventListener("pointermove", (e) => {
    if (!S.dragging) return;
    seek(at(e), "drag");
  });
  const end = (e) => {
    if (!S.dragging) return;
    S.dragging = false;
    seek(at(e));
  };
  tl.addEventListener("pointerup", end);
  tl.addEventListener("pointercancel", end);
})();

// ---- what Claude is doing ----
const STUCK_MS = 3 * 60 * 1000;
function status() {
  const ev = S.session.events ?? [];
  const sum = summarize(ev, Date.now());
  const lastSign = Math.max(sum.last ?? 0, S.session.lastTs ?? 0) || null;
  const quiet = lastSign ? Date.now() - lastSign : null;
  const ours = !!S.run.active;
  if (!S.run.claude && !S.session.id) return { tone: "bad", what: "No AI found", sub: "Install Antigravity, Claude Code, or OpenCode, then open this window again." };
  if (ours && !sum.working) return { tone: "work", what: `Starting ${aiName()}…`, clock: since(Date.now() - S.run.active.startedAt), sum };
  if (sum.working) {
    const turnClock = sum.turnStart ? since(Date.now() - sum.turnStart) : null;
    if (sum.running) {
      const t = sum.running;
      const runFor = Date.now() - (t.ts ?? Date.now());
      const out = { tone: "work", icon: t.type, what: t.type === "render" ? `Rendering: ${t.label}` : t.label, clock: since(runFor), sub: turnClock ? `Working for ${turnClock}` : "", sum };
      if (t.type !== "render" && quiet > 5 * 60 * 1000) Object.assign(out, { tone: "warn", sub: `This step has had no news for ${since(quiet)}. It may be stuck.`, stuck: true });
      else if (!ours && quiet > 45 * 1000 && ["write", "run", "render"].includes(t.type))
        out.sub = `${out.sub ? out.sub + ". " : ""}Taking a while? Check your terminal: ${aiName()} may be asking you something.`;
      return out;
    }
    const thinking = ev.length && ev[ev.length - 1].kind === "thinking";
    const out = { tone: "work", what: thinking ? "Thinking…" : "Working…", clock: turnClock, sub: "", sum };
    if (quiet > STUCK_MS) Object.assign(out, { tone: "warn", what: `No news from ${aiName()}`, sub: `Nothing new for ${since(quiet)}. It may be stuck.`, stuck: true });
    return out;
  }
  if (S.run.last && !S.run.last.ok && Date.now() - S.run.last.at < 30 * 60 * 1000)
    return { tone: "bad", what: `${aiName()} stopped`, sub: S.run.last.error || "It ended with an error.", sum };
  if (S.session.id) return { tone: "ok", what: "Waiting for you", sub: "Pause the video where something's wrong and say what to change.", sum };
  return { tone: "idle", what: "Nothing running", sub: "Send a message here, or start an AI session in this folder. This window follows it by itself.", sum };
}

function renderNow() {
  const s = status();
  const card = $("nowCard");
  card.className = `now ${s.tone === "warn" ? "warn" : s.tone === "bad" ? "bad" : ""}`;
  const dot = s.tone === "work" ? (s.icon ? `<span class="spin"></span>` : `<span class="dot work"></span>`) : `<span class="dot ${s.tone}"></span>`;
  card.innerHTML = `<div class="row">${dot}<div class="what">${esc(s.what)}</div>${s.clock ? `<span class="clock">${esc(s.clock)}</span>` : ""}</div>${s.sub ? `<div class="sub">${esc(s.sub)}</div>` : ""}${
    s.stuck && S.run.active ? `<div class="actions"><button class="btn" id="stuckStop">Stop it</button></div>` : ""
  }`;
  $("stuckStop")?.addEventListener("click", stopRun);
  const pill = $("statusPill");
  pill.innerHTML = `<span class="dot ${s.tone === "work" ? "work" : s.tone}"></span><b>${esc(s.tone === "work" ? `${aiName()} is working` : s.what)}</b>${s.clock && s.tone === "work" ? `<span>${esc(s.clock)}</span>` : ""}`;
  return s;
}

function renderTodos(sum) {
  const todos = sum?.todos;
  if (!todos?.length) return ($("todos").innerHTML = "");
  const done = todos.filter((t) => t.status === "completed").length;
  $("todos").innerHTML = `<div class="head"><span>${esc(aiName())}'s plan</span><span>${done} of ${todos.length} done</span></div><div class="bar"><i style="width:${(done / todos.length) * 100}%"></i></div><ul>${todos
    .map((t) => `<li class="${esc(t.status)}"><span class="box">${t.status === "completed" ? "✓" : t.status === "in_progress" ? "›" : "·"}</span><span>${esc(t.text)}</span></li>`)
    .join("")}</ul>`;
}

function renderSteps(sum) {
  const ev = S.session.events ?? [];
  const results = new Map();
  for (const e of ev) if (e.kind === "result") results.set(e.id, e);
  const items = [];
  for (const e of ev) {
    if (e.kind === "prompt") items.push({ turn: true, text: e.text, ts: e.ts });
    else if (e.kind === "tool" && e.name !== "TodoWrite") items.push(e);
  }
  const shown = items.slice(-140);
  const list = $("steps");
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  if (!shown.length) {
    list.innerHTML = `<li class="turn">No steps yet</li>`;
    return;
  }
  const openId = sum?.running?.id;
  list.innerHTML = shown
    .map((e) => {
      if (e.turn) return `<li class="turn" title="${esc(e.text)}">${esc(e.text.length > 60 ? e.text.slice(0, 59) + "…" : e.text)}</li>`;
      const r = results.get(e.id);
      const open = !r && e.id === openId;
      const fail = r && !r.ok;
      const ic = open ? `<span class="spin"></span>` : fail ? ICON.x : r ? ICON[e.type] ?? ICON.run : ICON.wait;
      const dur = r && e.ts && r.ts ? (r.ts - e.ts >= 1000 ? since(r.ts - e.ts) : "") : open ? since(Date.now() - (e.ts ?? Date.now())) : "";
      return `<li class="${open ? "open" : ""} ${fail ? "fail" : ""} ${S.expanded.has(e.id) ? "expanded" : ""}" data-id="${esc(e.id)}" data-ts="${e.ts ?? ""}"><span class="ic">${ic}</span><span class="lbl">${esc(e.label)}</span><span class="dur">${esc(dur)}</span>${
        e.detail ? `<span class="detail">${esc(e.detail)}${fail && r.preview ? `\n\n${esc(r.preview)}` : ""}</span>` : ""
      }</li>`;
    })
    .join("");
  list.querySelectorAll("li[data-id]").forEach((li) =>
    li.addEventListener("click", () => {
      const id = li.dataset.id;
      S.expanded.has(id) ? S.expanded.delete(id) : S.expanded.add(id);
      li.classList.toggle("expanded");
    }),
  );
  if (nearBottom) list.scrollTop = list.scrollHeight;
}

function renderActivity() {
  $("activityTitle").textContent = `What ${aiName()} is doing`;
  const s = renderNow();
  renderTodos(s.sum);
  renderSteps(s.sum);
  renderUsage();
  renderComposer();
}

// ---- what it costs ----
function renderUsage() {
  const ev = S.session.events ?? [];
  let lastPrompt = -1;
  const latest = new Map();
  ev.forEach((e, i) => {
    if (e.kind === "prompt") lastPrompt = i;
    if (e.kind === "usage") latest.set(e.id, { e, i });
  });
  const total = { tokens: 0, cost: 0, known: false };
  const turn = { tokens: 0, cost: 0, known: false };
  for (const { e, i } of latest.values()) {
    for (const t of i > lastPrompt ? [total, turn] : [total]) {
      t.tokens += e.tokens ?? 0;
      if (typeof e.cost === "number") (t.cost += e.cost), (t.known = true);
    }
  }
  const el = $("usage");
  const agent = aiKey();
  const lim = S.run.limit;
  if (!total.tokens && !(agent === "claude" && lim)) return (el.innerHTML = "");
  const model = agent === "opencode" ? modelInfo(S.session.model ?? S.settings.model) : null;
  const money = (t) => (t.known ? ` · <span>${fmtCost(t.cost)}</span>` : "");
  const zero = (t) => (t.known && t.cost === 0 ? "zero" : "");
  let html = `<div class="head">What it costs</div>`;
  if (total.tokens) {
    html += `<div class="row"><span>This chat</span><b class="${zero(total)}">${fmtTokens(total.tokens)} tokens${money(total)}</b></div>`;
    if (turn.tokens && turn.tokens !== total.tokens) html += `<div class="row"><span>Last request</span><b class="${zero(turn)}">${fmtTokens(turn.tokens)} tokens${money(turn)}</b></div>`;
  }
  if (agent === "antigravity") {
    const name = modelInfo(S.session.model ?? S.settings.model, "antigravity")?.name ?? S.session.model ?? S.settings.model ?? "Gemini";
    html += `<div class="note">${esc(name)}: included in your Google / Antigravity Pro plan.</div>`;
  } else if (agent === "opencode") {
    const name = model?.name ?? S.session.model ?? S.settings.model ?? "";
    html += `<div class="note">${esc(name)}${model?.local ? ": runs on your computer, so this costs nothing." : model?.free ? ": a free model, so this costs nothing." : model ? `: $${model.input} in / $${model.output} out per million tokens.` : ""}</div>`;
  } else {
    if (lim?.used != null) {
      const label = { five_hour: "5-hour limit", seven_day: "weekly limit", seven_day_opus: "weekly limit" }[lim.window] ?? "plan limit";
      html += `<div class="row"><span>Claude ${esc(label)}</span><b>${lim.used}% used</b></div><div class="meter"><i class="${lim.used >= 80 ? "high" : ""}" style="width:${Math.min(100, lim.used)}%"></i></div>`;
      if (lim.resetsAt) html += `<div class="note">Resets ${new Date(lim.resetsAt).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}.</div>`;
    }
    const api = S.notes.filter((n) => n.usage?.apiPrice && n.sessionId === S.session.id).reduce((a, n) => a + (n.usage.cost ?? 0), 0);
    html += `<div class="note">Included in your Claude plan${api ? `. At API prices, the notes from this window would have cost ${fmtCost(api)}` : ""}.</div>`;
  }
  el.innerHTML = html;
}

// ---- chat ----
function richText(t) {
  return esc(t)
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\n/g, "<br>")}</p>`)
    .join("");
}
const NOTE_STATE = {
  preparing: "Taking a picture of that frame…",
  queued: "Waiting: goes in as soon as the AI is free",
  sent: "With Claude",
  done: "Done",
  failed: "Didn't go through",
  unknown: "Sent",
};
function renderChat() {
  const box = $("messages");
  const nearBottom = S.chatToBottom || box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  S.chatToBottom = false;
  const sid = S.session.id;
  const items = [];
  for (const n of S.notes) {
    const mine = sid ? n.sessionId === sid || !n.sessionId : !n.sessionId;
    if (mine || n.status === "queued" || n.status === "preparing") items.push({ ts: n.createdAt, note: n });
  }
  for (const e of S.session.events ?? []) {
    if (e.kind === "text") items.push({ ts: e.ts ?? 0, text: e.text });
    else if (e.kind === "prompt" && !e.fromLite) items.push({ ts: e.ts ?? 0, terminal: e.text });
  }
  items.sort((a, b) => a.ts - b.ts);
  if (!items.length) {
    box.innerHTML = `<div class="chat-empty">Pause the video on the moment you want changed, then write it here, like<br><b>"make this title bigger"</b> or <b>"add a whoosh here"</b>.</div>`;
    return;
  }
  box.innerHTML = items
    .slice(-160)
    .map((it) => {
      if (it.text != null) return `<div class="msg claude"><div class="who">${esc(aiName())}</div>${richText(it.text.length > 3000 ? it.text.slice(0, 3000) + "…" : it.text)}</div>`;
      if (it.terminal != null) return `<div class="msg terminal"><div class="who">You, in the terminal</div>${esc(it.terminal.length > 600 ? it.terminal.slice(0, 600) + "…" : it.terminal)}</div>`;
      const n = it.note;
      const where = n.time != null ? `<span class="at" data-note="${n.id}" data-seek="${n.time}" data-src="${esc(n.source ?? "")}" data-entry="${esc(n.entry ?? "")}">${ICON.wait.replace("<svg", '<svg width="11" height="11"')} ${fmt(n.time)}${n.source && n.source !== "live" ? ` · ${esc(base(n.source))}` : ""}</span>` : "";
      const pic = n.picture ? `<img src="/p/${encPath(n.picture)}" alt="The frame you paused on" data-note="${n.id}" data-seek="${n.time}" data-src="${esc(n.source ?? "")}" data-entry="${esc(n.entry ?? "")}">` : "";
      const state = n.status === "failed" ? `Didn't go through: ${esc(n.error ?? "")}` : n.status === "sent" ? `With ${esc(AI_NAMES[n.agent] ?? aiName())}` : esc(NOTE_STATE[n.status] ?? "");
      const u = n.usage;
      const cost = u
        ? `<span class="cost">· ${fmtTokens(u.tokens)} tokens${u.cost != null ? ` · ${fmtCost(u.cost)}${u.apiPrice ? " at API prices" : ""}` : ""}${u.notes > 1 ? ` for ${u.notes} notes` : ""}</span>`
        : "";
      const icon = n.status === "done" ? ICON.check : n.status === "failed" ? ICON.x : n.status === "sent" ? `<span class="spin"></span>` : ICON.wait;
      const cancel = n.status === "queued" || n.status === "failed" ? ` <button class="link" data-cancel="${n.id}">Remove</button>` : "";
      const now = n.status === "queued" && S.waiting && !S.run.active ? ` <button class="link" data-sendnow="1">Send now</button>` : "";
      return `<div class="msg me ${n.status === "failed" ? "failed" : ""}" data-msg="${n.id}">${where}${pic}<div>${esc(n.text)}</div><div class="state"><span class="ic" style="width:13px;height:13px;display:inline-grid">${icon.replace("<svg", '<svg width="13" height="13"')}</span>${state}${cost}${cancel}${now}</div></div>`;
    })
    .join("");
  box.querySelectorAll("[data-seek]").forEach((el) =>
    el.addEventListener("click", () => {
      const src = el.dataset.src;
      const want = src === "live" ? { type: "live", entry: el.dataset.entry } : src ? { type: "file", path: src } : null;
      const t = Number(el.dataset.seek);
      const marks = S.notes.find((x) => x.id === el.dataset.note)?.marks;
      const circle = () => marks?.length && showMarks(marks, t);
      if (want && (want.type !== S.source?.type || (want.type === "live" ? want.entry !== S.source.entry : want.path !== S.source.path))) {
        if (want.type === "live" && !S.entries.includes(want.entry)) return;
        if (want.type === "file" && !S.videos.some((v) => v.path === want.path)) return;
        setSource(want);
        setTimeout(() => (seek(t), circle()), 600);
      } else {
        pause();
        seek(t);
        circle();
      }
    }),
  );
  box.querySelectorAll("[data-cancel]").forEach((b) => b.addEventListener("click", () => api("/api/cancel", { id: b.dataset.cancel })));
  box.querySelectorAll("[data-sendnow]").forEach((b) => b.addEventListener("click", () => api("/api/send-now", {})));
  if (nearBottom) {
    box.scrollTop = box.scrollHeight;
    // Pictures load after this; keep the newest message in view once they do.
    box.querySelectorAll("img").forEach((img) => img.complete || img.addEventListener("load", () => (box.scrollTop = box.scrollHeight), { once: true }));
  }
}

function renderAtTag() {
  const tag = document.querySelector("#atChip .tag.live-t");
  if (tag) tag.textContent = fmt(S.t);
}
function renderComposer() {
  const chip = $("atChip");
  if (S.source && S.dur > 0) {
    const where = S.source.type === "live" ? "the live preview" : base(S.source.path);
    chip.innerHTML = S.attach
      ? `<span class="tag live-t">${fmt(S.t)}</span><span class="where">${S.playing ? "pauses when you type" : S.marks.length && !S.marksSent ? "with your circle" : `on ${esc(where)}`}</span><span class="spacer"></span><button type="button" class="link" id="detach">Any moment</button>`
      : `<span class="tag off">Any moment</span><span class="spacer"></span><button type="button" class="link" id="attach">Use ${fmt(S.t)}</button>`;
    $("detach")?.addEventListener("click", () => ((S.attach = false), renderComposer()));
    $("attach")?.addEventListener("click", () => ((S.attach = true), renderComposer()));
  } else chip.innerHTML = "";
  const busy = !!S.run.active;
  $("stopBtn").classList.toggle("show", busy);
  $("sendBtn").textContent = busy || S.waiting ? "Add note" : "Send";
  let hint = "";
  if (!S.run.claude) hint = "No AI found on this computer (Antigravity, Claude Code, or OpenCode).";
  else if (busy) hint = `${aiName()} is working. New notes go in as soon as it's done.`;
  else if (S.waiting) hint = `${aiName()} is busy in your terminal. Notes go in when it finishes.`;
  else if (!S.session.id) hint = `This starts a new ${aiName()} session in this folder.`;
  $("composerHint").textContent = hint;
}

function renderSessionPick() {
  const sel = $("sessionPick");
  const opts = S.sessions.map(
    (s) => `<option value="${esc(s.agent)}:${esc(s.id)}" ${s.id === S.session.id ? "selected" : ""}>${s.agent === "opencode" ? "OpenCode · " : s.agent === "antigravity" ? "Antigravity · " : ""}${esc(s.title.length > 46 ? s.title.slice(0, 45) + "…" : s.title)} · ${ago(s.mtime)}</option>`,
  );
  if (S.session.id && !S.sessions.some((s) => s.id === S.session.id)) opts.unshift(`<option value="${esc(S.session.agent)}:${esc(S.session.id)}" selected>${esc(S.session.title || "This session")}</option>`);
  if (!S.session.id) opts.unshift(`<option value="" selected>New chat</option>`);
  opts.push(`<option value="__new">+ New chat</option>`);
  sel.innerHTML = opts.join("");
  enhanceAllSelects();
}
$("sessionPick").addEventListener("change", (e) => {
  const v = e.target.value;
  if (v === "__new" || !v) return void api("/api/follow", { id: null });
  const i = v.indexOf(":");
  void api("/api/follow", { agent: v.slice(0, i), id: v.slice(i + 1) });
});
$("newChatBtn").addEventListener("click", () => api("/api/follow", { id: null }));

// ---- the AI and model picker ----
function renderAi() {
  const row = $("aiRow");
  const st = S.settings;
  const installed = Object.entries(st.agents ?? {}).filter(([, on]) => on).map(([k]) => k);
  if (!installed.length) return (row.innerHTML = `<label>No AI found: install Antigravity, Claude Code, or OpenCode.</label>`);
  const locked = !!S.session.id; // a session goes on with the AI it started with
  const agent = locked ? S.session.agent : st.agent;
  const agentLabels = { antigravity: "Antigravity (Gemini)", claude: "Claude Code", opencode: "OpenCode" };
  const agentSel = `<select id="agentPick" ${locked || installed.length < 2 ? "disabled" : ""} title="${locked ? "This chat goes on with the AI it started with. Start a new chat to switch." : "Which AI gets your notes"}">${["antigravity", "claude", "opencode"]
    .filter((k) => installed.includes(k) || k === agent)
    .map((k) => `<option value="${k}" ${k === agent ? "selected" : ""}>${agentLabels[k] ?? k}</option>`)
    .join("")}</select>`;
  let modelSel = "";
  let why = "";
  if (agent === "antigravity") {
    const current = S.session.model ?? st.model;
    const rawList = st.modelsByAgent?.antigravity ?? st.models ?? [];
    const list = rawList.length ? rawList : current ? [{ id: current, name: current, pro: true, image: true }] : [];
    modelSel = `<select id="modelPick" title="The Gemini model Antigravity uses for your next note">${list
      .map((m) => `<option value="${esc(m.id)}" ${m.id === current ? "selected" : ""}>${esc(m.name)} · sees pictures</option>`)
      .join("")}</select><span class="free">PRO PLAN</span><label class="agy-perm" title="Allow Antigravity to run terminal/FFmpeg commands unattended (--dangerously-skip-permissions); leave unchecked for accept-edits mode."><input type="checkbox" id="agyPermChk" ${st.agyAutoApprove ? "checked" : ""} /> Auto-approve cmds</label>`;
    why = "Runs via your Antigravity / Google Pro login.";
  } else if (agent === "opencode") {
    const current = st.model ?? S.session.model;
    const rawList = st.modelsByAgent?.opencode ?? st.models ?? [];
    const list = rawList.length ? rawList : current ? [{ id: current, name: current }] : [];
    modelSel = `<select id="modelPick" title="The model OpenCode uses for your next note">${list
      .map((m) => `<option value="${esc(m.id)}" ${m.id === current ? "selected" : ""}>${esc(m.name)}${m.local ? " · on this computer" : m.free ? " · free" : m.input != null ? ` · $${m.input}/$${m.output}` : ""}${m.image ? " · sees pictures" : ""}</option>`)
      .join("")}</select>`;
    const m = modelInfo(current);
    if (m?.free) modelSel += `<span class="free">${m.local ? "LOCAL · FREE" : "FREE"}</span>`;
    const w = st.localWarning;
    if (m?.local && w?.model === m.id)
      why = `Ollama gives this model only ${w.context.toLocaleString()} tokens of memory, too few for its instructions. Open Ollama, Settings, and set Context length to 32k or more, then send again.`;
    else if (m?.local) why = "Runs on your computer: free and private, but slower. Circle what you mean: it tells the model the exact line to change.";
    else if (m && !m.image) why = "This model can't see pictures: it gets the exact second, not the frame.";
  }
  row.innerHTML = `<label>AI</label>${agentSel}${modelSel}${why ? `<span class="why">${esc(why)}</span>` : ""}`;
  $("agentPick")?.addEventListener("change", (e) => api("/api/settings", { agent: e.target.value }));
  $("modelPick")?.addEventListener("change", (e) => api("/api/settings", { model: e.target.value }));
  $("agyPermChk")?.addEventListener("change", (e) => api("/api/settings", { agyAutoApprove: e.target.checked }));
  enhanceAllSelects();
}

// ---- sending ----
async function sendNote(text, { anyMoment = false } = {}) {
  text = text.trim();
  if (!text) return;
  if (S.playing) pause();
  const body = { text };
  const circled = !anyMoment && S.attach && S.marks.length > 0;
  if (!anyMoment && S.attach && S.source && S.dur > 0) {
    body.time = Math.round(S.t * 1000) / 1000;
    if (S.source.type === "live") Object.assign(body, { source: "live", entry: S.source.entry });
    else body.source = S.source.path;
    if (circled) {
      body.region = marksBox();
      body.marks = S.marks;
      if (S.source.type === "live") body.inside = await insideCircle(body.region);
    }
    // With a circle, or from a video file, the picture is made here; a plain live frame is taken by the tool.
    if (circled || S.source.type === "file") {
      $("composerHint").textContent = "Taking the picture of that frame…";
      body.picture = await composePicture();
    }
  }
  S.chatToBottom = true;
  const r = await api("/api/note", body);
  if (r.error) toast(r.error);
  // The circle stays on the frame while the AI works, so you see the change land in it.
  else if (circled) showMarks(S.marks, S.marksAt);
  renderComposer();
}
$("composer").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("input").value;
  $("input").value = "";
  void sendNote(v);
});
$("input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $("composer").requestSubmit();
  }
});
$("input").addEventListener("focus", () => S.playing && pause());
$("input").addEventListener("input", () => S.marks.length && !S.marksSent && prefetchFrame());
$("renderBtn").addEventListener("click", () => {
  if (S.source?.type === "live") {
    void sendNote("Render the final video now.", { anyMoment: true });
    return;
  }
  $("exportModal").hidden = false;
  renderExportState();
});
$("closeExportBtn").addEventListener("click", () => ($("exportModal").hidden = true));
$("askAiRenderBtn").addEventListener("click", () => {
  $("exportModal").hidden = true;
  void sendNote("Render the final video now.", { anyMoment: true });
});
$("startRenderBtn").addEventListener("click", () => {
  void api("/api/render", {
    video: S.source?.path,
    duration: S.dur,
    options: {
      outputName: $("expName").value.trim() || "Episode_Render.mp4",
      resolution: $("expRes").value,
      speedBadge: $("expBadge").checked,
      normalizeAudio: $("expNorm").checked,
    },
  });
});
$("stopRenderBtn").addEventListener("click", () => void api("/api/render/stop", {}));

function renderExportState() {
  const r = S.render ?? {};
  $("expProgress").hidden = !r.active && !r.error && r.pct === 0;
  $("expBarFill").style.width = `${r.pct ?? 0}%`;
  $("expStage").textContent = r.error ? `Error: ${r.error}` : r.lastFile ? `Saved: ${r.lastFile}` : r.stage || "";
  $("startRenderBtn").disabled = !!r.active;
  $("stopRenderBtn").hidden = !r.active;
}

async function setRangeAction(action, speed = 1) {
  if (S.source?.type !== "file") return;
  if (S.rangeIn == null || S.rangeOut == null || !(S.rangeOut > S.rangeIn)) {
    return toast("Set In (I) and Out (O) points on the timeline first.", null, null, 4000);
  }
  await api("/api/edl/range", { video: S.source.path, duration: S.dur, start: S.rangeIn, end: S.rangeOut, action, speed });
}
function snapTime(t) {
  if (!S.snap || !S.edl?.segments?.length) return t;
  const pts = [0, S.dur];
  for (const s of S.edl.segments) pts.push(s.start, s.end);
  for (const p of pts) if (Math.abs(p - t) <= 1.5) return p;
  return t;
}
$("snapBtn").addEventListener("click", () => {
  S.snap = !S.snap;
  $("snapBtn").classList.toggle("active", S.snap);
});
$("inBtn").addEventListener("click", () => ((S.rangeIn = snapTime(S.t)), renderTimeline()));
$("outBtn").addEventListener("click", () => ((S.rangeOut = snapTime(S.t)), renderTimeline()));
$("cutRangeBtn").addEventListener("click", () => void setRangeAction("cut", 1));
$("speed4Btn").addEventListener("click", () => void setRangeAction("speed", 4));
$("speed2Btn").addEventListener("click", () => void setRangeAction("speed", 2));
$("keepRangeBtn").addEventListener("click", () => void setRangeAction("keep", 1));
$("resetEdlBtn").addEventListener("click", () => void api("/api/edl/reset", { video: S.source?.path, duration: S.dur }));
$("addSfxBtn").addEventListener("click", () => {
  if (S.source?.type !== "file") return;
  const preset = $("sfxPick").value;
  playSfxPreset(preset);
  void api("/api/edl/sfx", { video: S.source.path, duration: S.dur, time: S.t, preset });
});
$("edlPreviewChk").addEventListener("change", (e) => {
  S.edlPreview = e.target.checked;
  if (!S.edlPreview && S.video) S.video.playbackRate = 1;
});
$("autoEditBtn").addEventListener("click", () => {
  if (S.source?.type !== "file") return;
  toast("Analyzing video & building rough cut…", null, null, 5000);
  void api("/api/analyze", { video: S.source.path, autoEdit: true, targetMinutes: 15, speedFactor: 4 });
});
$("handEditBtn").addEventListener("click", () => setTool("pointer"));
$("circleToolBtn").addEventListener("click", () => setTool("circle"));
$("arrowToolBtn").addEventListener("click", () => setTool("arrow"));
$("clearToolBtn").addEventListener("click", () => clearMarks());

function setTool(tool) {
  S.tool = tool;
  S.handEdit = tool === "pointer" && S.source?.type === "live";
  $("handEditBtn").classList.toggle("active", tool === "pointer");
  $("circleToolBtn").classList.toggle("active", tool === "circle");
  $("arrowToolBtn").classList.toggle("active", tool === "arrow");
  $("marks").style.pointerEvents = S.handEdit ? "none" : "";
  if (S.handEdit) pause();
  S.frame?.contentWindow?.postMessage({ source: "lite-parent", type: "hand-edit", enabled: S.handEdit }, PREVIEW_BASE);
}

$("loopBtn").addEventListener("click", () => {
  S.loop = !S.loop;
  if (S.video) S.video.loop = S.loop;
  $("loopBtn").classList.toggle("active", S.loop);
});
$("rateBtn").addEventListener("click", () => {
  const rates = [1, 1.5, 2, 4];
  S.rate = rates[(rates.indexOf(S.rate) + 1) % rates.length];
  $("rateBtn").textContent = `${S.rate}×`;
  if (S.video && !S.edlPreview) S.video.playbackRate = S.rate;
});
$("fsBtn").addEventListener("click", () => {
  const el = $("viewer");
  if (document.fullscreenElement) void document.exitFullscreen();
  else void el.requestFullscreen?.();
});
$("tlZoom").addEventListener("input", (e) => {
  $("timeline").style.setProperty("--zoom", e.target.value);
});

// ---- Studio navigation: rail, tabs, styles presets, assets, versions, quick chips ----
const FULL_VIEWS = ["styles", "thumbs", "scripts", "research", "voice", "overlays", "autopilot"];
let activeRail = "activity";
function setMainView(view) {
  document.querySelectorAll("#modeTabs .mode-tab").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  const isFull = FULL_VIEWS.includes(view);
  $("editorStage").hidden = isFull;
  $("stylesView").hidden = view !== "styles";
  $("thumbsView").hidden = view !== "thumbs";
  $("scriptsView").hidden = view !== "scripts";
  $("researchView").hidden = view !== "research";
  $("voiceView").hidden = view !== "voice";
  $("overlaysView").hidden = view !== "overlays";
  if (view === "overlays" && !$("ovlSearchResults")?.children.length) void runOverlaySearch();
  $("autopilotView").hidden = view !== "autopilot";
  if (isFull) {
    document.querySelectorAll(".rail-btn").forEach((b) => b.classList.toggle("active", b.dataset.rail === view));
  } else {
    document.querySelectorAll(".rail-btn").forEach((b) => b.classList.toggle("active", b.dataset.rail === activeRail));
  }
}
function setRail(rail) {
  if (FULL_VIEWS.includes(rail)) return setMainView(rail);
  if (activeRail === rail && FULL_VIEWS.every((v) => $(`${v}View`).hidden) && !$("studioShell").classList.contains("collapsed") && rail !== "assets") {
    $("studioShell").classList.add("collapsed");
    return;
  }
  activeRail = rail;
  $("studioShell").classList.remove("collapsed");
  setMainView("editor");
  document.querySelectorAll(".rail-btn").forEach((b) => b.classList.toggle("active", b.dataset.rail === rail));
  $("paneActivity").hidden = rail !== "activity";
  $("paneAssets").hidden = rail !== "assets";
  $("paneHistory").hidden = rail !== "history";
}
document.querySelectorAll("#modeTabs .mode-tab").forEach((b) => b.addEventListener("click", () => setMainView(b.dataset.view)));
document.querySelectorAll(".rail-btn").forEach((b) => b.addEventListener("click", () => setRail(b.dataset.rail)));

function styleThumbSvg(id, badge) {
  const map = {
    "funny-ep": `<svg viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e1b4b"/><stop offset="1" stop-color="#31102f"/></linearGradient></defs><rect width="320" height="180" fill="url(#g1)"/><rect x="14" y="14" width="292" height="114" rx="8" fill="#0f172a" stroke="#334155"/><rect x="234" y="22" width="62" height="22" rx="5" fill="#000" fill-opacity="0.75"/><text x="265" y="37" fill="#ffd166" font-family="monospace" font-size="12" font-weight="700" text-anchor="middle">4x &gt;&gt;</text><text x="160" y="106" fill="#ffe600" stroke="#000" stroke-width="5" paint-order="stroke" font-family="Impact,sans-serif" font-size="30" font-weight="900" text-anchor="middle">NO WAY!!</text><rect x="14" y="138" width="48" height="24" rx="4" fill="#ef4444" fill-opacity="0.35"/><rect x="66" y="138" width="84" height="24" rx="4" fill="#22c55e" fill-opacity="0.45"/><rect x="154" y="138" width="56" height="24" rx="4" fill="#f59e0b" fill-opacity="0.55"/><rect x="214" y="138" width="92" height="24" rx="4" fill="#22c55e" fill-opacity="0.45"/><text x="38" y="154" fill="#fca5a5" font-family="monospace" font-size="9" text-anchor="middle">CUT</text><text x="182" y="154" fill="#fde68a" font-family="monospace" font-size="9" text-anchor="middle">4x</text></svg>`,
    "fast-montage": `<svg viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="180" fill="#18120b"/><rect x="16" y="20" width="88" height="96" rx="6" fill="#292018" stroke="#f59e0b"/><rect x="116" y="20" width="88" height="96" rx="6" fill="#292018" stroke="#ef4444"/><rect x="216" y="20" width="88" height="96" rx="6" fill="#292018" stroke="#f59e0b"/><text x="60" y="74" fill="#fbbf24" font-family="monospace" font-size="18" font-weight="700" text-anchor="middle">1x</text><text x="160" y="74" fill="#f87171" font-family="monospace" font-size="18" font-weight="700" text-anchor="middle">4x &gt;&gt;</text><text x="260" y="74" fill="#fbbf24" font-family="monospace" font-size="18" font-weight="700" text-anchor="middle">1x</text><path d="M20 148h280" stroke="#444" stroke-width="6" stroke-linecap="round"/><path d="M20 148h70M120 148h80M230 148h70" stroke="#f59e0b" stroke-width="6" stroke-linecap="round"/></svg>`,
    "highlight-reel": `<svg viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="180" fill="#0b1220"/><rect x="16" y="24" width="134" height="88" rx="8" fill="#1e293b" stroke="#60a5fa"/><rect x="170" y="24" width="134" height="88" rx="8" fill="#1e293b" stroke="#8b5cf6"/><polygon points="75,56 75,80 95,68" fill="#60a5fa"/><polygon points="229,56 229,80 249,68" fill="#a78bfa"/><rect x="16" y="132" width="288" height="22" rx="5" fill="#1e293b"/><rect x="20" y="135" width="76" height="16" rx="3" fill="#22c55e"/><rect x="114" y="135" width="90" height="16" rx="3" fill="#22c55e"/><rect x="220" y="135" width="80" height="16" rx="3" fill="#22c55e"/></svg>`,
    "chill-series": `<svg viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="180" fill="#071915"/><rect x="16" y="22" width="288" height="104" rx="8" fill="#0d2620" stroke="#10b981" stroke-opacity="0.5"/><path d="M28 84 Q58 44 88 84 T148 84 T208 84 T268 84 T292 84" fill="none" stroke="#34d399" stroke-width="3"/><rect x="16" y="138" width="288" height="20" rx="4" fill="#10b981" fill-opacity="0.35"/><text x="160" y="152" fill="#6ee7b7" font-family="monospace" font-size="10" text-anchor="middle">LONG-FORM · 1x COMMENTARY + 3x TRAVEL</text></svg>`,
    "shorts-hook": `<svg viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="180" fill="#160c1f"/><rect x="118" y="12" width="84" height="156" rx="12" fill="#09090b" stroke="#ec4899" stroke-width="2"/><text x="160" y="76" fill="#fff" font-family="sans-serif" font-size="14" font-weight="800" text-anchor="middle">WAIT FOR</text><text x="160" y="96" fill="#f472b6" font-family="sans-serif" font-size="16" font-weight="900" text-anchor="middle">IT...</text><rect x="130" y="136" width="60" height="14" rx="7" fill="#ec4899" fill-opacity="0.35"/><text x="160" y="146" fill="#fbcfe8" font-family="monospace" font-size="8" text-anchor="middle">9:16 HOOK</text></svg>`,
    "hyperframes-kit": `<svg viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="180" fill="#111827"/><rect x="24" y="24" width="272" height="132" rx="8" fill="#030712" stroke="#4b5563"/><text x="42" y="54" fill="#93c5fd" font-family="monospace" font-size="12">&lt;div data-composition-id=&quot;main&quot;&gt;</text><rect x="54" y="70" width="212" height="44" rx="8" fill="#1f2937" stroke="#60a5fa"/><text x="160" y="97" fill="#fff" font-family="sans-serif" font-size="16" font-weight="700" text-anchor="middle">Animated HTML Scene</text><text x="42" y="138" fill="#93c5fd" font-family="monospace" font-size="12">&lt;/div&gt;</text></svg>`,
    "gaming-meme-pack": `<svg viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="180" fill="#1a0b12"/><rect x="20" y="20" width="68" height="24" rx="6" fill="#ff5a36"/><text x="54" y="36" fill="#fff" font-family="sans-serif" font-size="11" font-weight="800" text-anchor="middle">EP 1</text><text x="160" y="108" fill="#ffe600" stroke="#000" stroke-width="5" paint-order="stroke" font-family="Impact,sans-serif" font-size="34" font-weight="900" text-anchor="middle">MEME PACK</text><text x="160" y="148" fill="#fda4af" font-family="monospace" font-size="10" text-anchor="middle">IMPACT TEXT + ZOOM + SFX</text></svg>`,
    "kinetic-captions": `<svg viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="180" fill="#0f172a"/><rect x="44" y="56" width="232" height="64" rx="12" fill="#020617" stroke="#3b82f6"/><text x="115" y="96" fill="#fff" font-family="sans-serif" font-size="22" font-weight="800" text-anchor="middle">Kinetic</text><text x="212" y="96" fill="#4ade80" font-family="sans-serif" font-size="22" font-weight="800" text-anchor="middle">Words</text></svg>`,
    "neon-arcade": `<svg viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="180" fill="#090414"/><path d="M0 120h320M0 145h320M80 120l-40 60M160 120v60M240 120l40 60" stroke="#ec4899" stroke-opacity="0.4"/><text x="160" y="88" fill="#22d3ee" font-family="sans-serif" font-size="34" font-weight="900" text-anchor="middle">PART 1</text></svg>`,
    "docu-card": `<svg viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="180" fill="#f4efe6"/><text x="160" y="88" fill="#1c1917" font-family="Georgia,serif" font-size="28" font-weight="700" text-anchor="middle">Chapter One</text><line x1="76" y1="102" x2="244" y2="102" stroke="#dc2626" stroke-width="4"/></svg>`,
  };
  return map[id] || `<svg viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="180" fill="#111827"/><text x="160" y="96" fill="#e5e7eb" font-family="monospace" font-size="14" font-weight="700" text-anchor="middle">${esc(badge || "STYLE")}</text></svg>`;
}

const STYLES_PRESETS = [
  { id: "funny-ep", grad: "linear-gradient(135deg,#ff5a36,#b8295a)", badge: "GAMING · <18M", title: "Funny Gaming Episode", desc: "Cuts loading screens & dead air, speeds up repetitive running 4×, keeps hype moments & fails at 1×.", targetMinutes: 16, speedFactor: 4 },
  { id: "fast-montage", grad: "linear-gradient(135deg,#f59e0b,#ef4444)", badge: "HIGH PACE · <10M", title: "Fast Montage", desc: "Aggressive pacing: keeps only top action peaks at 1× and compresses travel at 4×.", targetMinutes: 9, speedFactor: 4 },
  { id: "highlight-reel", grad: "linear-gradient(135deg,#3b82f6,#8b5cf6)", badge: "1× ONLY · <12M", title: "Highlight Reel", desc: "Zero speedups — clean jump cuts between the best moments and reactions.", targetMinutes: 12, speedFactor: 6 },
  { id: "chill-series", grad: "linear-gradient(135deg,#10b981,#0f766e)", badge: "STORY · <25M", title: "Chill Series Part", desc: "Preserves full commentary & exploration while trimming only silent/idle stretches.", targetMinutes: 24, speedFactor: 3 },
  { id: "shorts-hook", grad: "linear-gradient(135deg,#ec4899,#6366f1)", badge: "SHORTS · <3M", title: "Shorts / Hook Cut", desc: "Extracts only the loudest, highest-action moments for short-form clips.", targetMinutes: 2.5, speedFactor: 4 },
  { id: "hyperframes-kit", grad: "linear-gradient(135deg,#1f2937,#4b5563)", badge: "LIVE CODE", title: "HyperFrames Motion", desc: "Ask the AI to scaffold an animated HTML composition with captions, zooms, and SFX.", aiPrompt: "Create a HyperFrames index.html composition for this project with animated captions and transitions." },
];
$("stylesGrid").innerHTML = STYLES_PRESETS.map(
  (s) => `<div class="style-card" data-style="${s.id}"><div class="style-art">${styleThumbSvg(s.id, s.badge)}</div><div class="style-body"><h3>${esc(s.title)}</h3><p>${esc(s.desc)}</p></div></div>`,
).join("");
$("stylesGrid").querySelectorAll(".style-card").forEach((c) =>
  c.addEventListener("click", () => {
    const p = STYLES_PRESETS.find((x) => x.id === c.dataset.style);
    if (!p) return;
    if (p.aiPrompt) {
      setMainView("editor");
      void sendNote(p.aiPrompt, { anyMoment: true });
      return;
    }
    if (S.source?.type !== "file") return toast("Select a video file first.", null, null, 4000);
    setMainView("editor");
    toast(`Applying "${p.title}"…`, null, null, 5000);
    void api("/api/analyze", { video: S.source.path, autoEdit: true, targetMinutes: p.targetMinutes, speedFactor: p.speedFactor });
  }),
);

function renderAssetsAndVersions() {
  const al = $("assetsList");
  if (al) {
    const isFile = S.source?.type === "file";
    const items = [
      ...S.entries.map((e) => `<div class="asset-card ${S.source?.type === "live" && S.source.entry === e ? "active" : ""}" data-live="${esc(e)}"><span>Live: ${esc(e)}</span><span class="meta">HTML</span></div>`),
      ...S.videos.map((v) => {
        const active = isFile && S.source.path === v.path;
        return `<div class="asset-card ${active ? "active" : ""}" data-file="${esc(v.path)}"><span>${esc(base(v.path))}</span><span class="sv-actions"><span class="meta">${(v.size / 1e6).toFixed(0)} MB</span>${isFile && !active ? `<button class="btn ghost sm" data-add-ovl="${esc(v.path)}">+ PiP</button>` : ""}</span></div>`;
      }),
      ...(S.projectOverlays ?? []).map((o) => `<div class="asset-card"><span>${esc(base(o.path))}</span><span class="sv-actions"><span class="meta">${o.kind === "gif" ? "GIF" : "IMG"}</span><button class="btn ghost sm" data-add-ovl="${esc(o.path)}">+ Overlay</button></span></div>`),
      ...(S.projectAudio ?? []).map((a) => `<div class="asset-card"><span>${esc(base(a.path))}</span><span class="sv-actions"><span class="meta">AUDIO</span><button class="btn ghost sm" data-add-aud="${esc(a.path)}">+ Audio</button></span></div>`),
    ];
    al.innerHTML = items.join("") || `<div class="empty-msg">No media files found in this folder.</div>`;
    al.querySelectorAll("[data-live]").forEach((el) => el.addEventListener("click", () => setSource({ type: "live", entry: el.dataset.live })));
    al.querySelectorAll("[data-file]").forEach((el) => el.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      setSource({ type: "file", path: el.dataset.file });
    }));
    al.querySelectorAll("[data-add-ovl]").forEach((b) =>
      b.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (S.source?.type !== "file") return toast("Select a video first.", null, null, 2500);
        await api("/api/edl/overlay", { video: S.source.path, duration: S.dur, time: S.t, path: b.dataset.addOvl, label: base(b.dataset.addOvl) });
        toast(`Added ${base(b.dataset.addOvl)} to Overlays at ${fmt(S.t)}`, null, null, 2500);
      }),
    );
    al.querySelectorAll("[data-add-aud]").forEach((b) =>
      b.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (S.source?.type !== "file") return toast("Select a video first.", null, null, 2500);
        await api("/api/edl/sfx", { video: S.source.path, duration: S.dur, time: S.t, filePath: b.dataset.addAud, label: base(b.dataset.addAud) });
        toast(`Added ${base(b.dataset.addAud)} to Audio at ${fmt(S.t)}`, null, null, 2500);
      }),
    );
  }
  const vl = $("versionsList");
  if (vl) {
    vl.innerHTML = (S.edlVersions ?? []).length
      ? S.edlVersions
          .map((v) => {
            const d = v.diff ? ` · ${v.diff.cuts} cuts, ${v.diff.speeds} fast (${fmt(v.diff.effectiveSeconds).replace(/\.0$/, "")})` : "";
            return `<div class="ver-card"><div><b>${esc(v.name)}</b> · ${esc(v.label)}<div class="meta">${ago(v.createdAt)}${esc(d)}</div></div><button class="btn ghost sm" data-rev="${v.id}">Revert</button></div>`;
          })
          .join("")
      : `<div class="empty-msg">No snapshots yet. Click Save V+ or Auto-Edit to create one.</div>`;
    vl.querySelectorAll("[data-rev]").forEach((b) => b.addEventListener("click", () => void api("/api/edl/revert", { id: b.dataset.rev })));
  }
}
$("saveSnapBtn").addEventListener("click", () => void api("/api/edl/snapshot", { label: "Manual snapshot" }));

document.querySelectorAll(".qchip").forEach((b) =>
  b.addEventListener("click", () => {
    $("input").value = b.dataset.prompt;
    $("input").focus();
  }),
);
function stopRun() {
  void api("/api/stop", {});
}
$("stopBtn").addEventListener("click", stopRun);

// ---- transport buttons and keys ----
$("playBtn").addEventListener("click", () => (S.playing ? pause() : play()));
$("backBtn").innerHTML = ICON.back;
$("fwdBtn").innerHTML = ICON.fwd;
$("reloadBtn").innerHTML = ICON.reload;
$("backBtn").addEventListener("click", () => step(-1));
$("fwdBtn").addEventListener("click", () => step(1));
$("reloadBtn").addEventListener("click", () => mountSource());
$("muteBtn").addEventListener("click", () => {
  S.muted = !S.muted;
  if (S.video) S.video.muted = S.muted;
  control("set-muted", { muted: S.muted });
  renderTransport();
});
document.addEventListener("keydown", (e) => {
  if (e.target.closest?.("textarea, input, select")) return;
  if (e.key === " ") {
    e.preventDefault();
    S.playing ? pause() : play();
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    e.shiftKey ? (pause(), seek(S.t - 1)) : step(-1);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    e.shiftKey ? (pause(), seek(S.t + 1)) : step(1);
  } else if (e.key === "v" || e.key === "V") {
    setTool("pointer");
  } else if (e.key === "c" || e.key === "C") {
    setTool("circle");
  } else if (e.key === "a" || e.key === "A") {
    setTool("arrow");
  } else if (e.key === "Escape") {
    clearMarks();
  } else if (e.key === "i" || e.key === "I") {
    if (S.source?.type === "file") ((S.rangeIn = snapTime(S.t)), renderTimeline());
  } else if (e.key === "o" || e.key === "O") {
    if (S.source?.type === "file") ((S.rangeOut = snapTime(S.t)), renderTimeline());
  } else if (e.key === "x" || e.key === "X") {
    void setRangeAction("cut", 1);
  } else if (e.key === "s" || e.key === "S") {
    void setRangeAction("speed", 4);
  }
});

// ======================================================================
// Start, and stay up to date
// ======================================================================
function applyProject(p) {
  const before = new Map(S.videos.map((v) => [v.path, v.mtime]));
  S.entries = p.entries ?? [];
  S.entryInfo = p.entryInfo ?? {};
  S.videos = p.videos ?? [];
  S.projectOverlays = p.overlays ?? [];
  S.projectAudio = p.audio ?? [];
  return S.videos.find((v) => !before.has(v.path) || before.get(v.path) < v.mtime);
}

async function load() {
  const st = await api("/api/state");
  if (st.error) {
    $("empty").innerHTML = `<div><b>Can't reach the tool</b>${esc(st.error)}</div>`;
    return;
  }
  S.folder = st.folder;
  $("folder").textContent = st.folder;
  $("folder").title = st.root;
  document.title = `${st.folder} · Final Phase Lite`;
  applyProject(st);
  S.sessions = st.sessions;
  S.session = st.session;
  S.run = st.run;
  S.notes = st.notes;
  S.settings = st.settings ?? S.settings;
  S.edl = st.edl ?? S.edl;
  S.edlVersions = st.edlVersions ?? S.edlVersions;
  S.thumbs = st.thumbs ?? S.thumbs;
  S.scripts = st.scripts ?? S.scripts;
  S.research = st.research ?? S.research;
  S.audioFiles = st.audioFiles ?? S.audioFiles;
  S.overlayFiles = st.overlayFiles ?? S.overlayFiles;
  S.starterOverlays = st.starterOverlays ?? S.starterOverlays;
  S.projectOverlays = st.overlays ?? S.projectOverlays;
  S.projectAudio = st.audio ?? S.projectAudio;
  S.kits = st.kits ?? S.kits;
  S.autopilot = st.autopilot ?? S.autopilot;
  S.history = st.history ?? { canUndo: false, canRedo: false };
  renderHistoryBtns();
  renderThumbsUi();
  renderStudioDocs();
  renderAudioLib();
  renderOverlaysView();
  renderKits();
  renderAutopilot();
  renderInlineWipe();
  S.analysis = st.analysis ?? S.analysis;
  S.render = st.render ?? S.render;
  if (Array.isArray(st.sfxPresets) && !$("sfxPick").options.length) {
    const core = st.sfxPresets.filter((x) => !String(x.id).startsWith("pack:"));
    $("sfxPick").innerHTML = core.map((x) => `<option value="${esc(x.id)}">${esc(x.name || x.label)}</option>`).join("");
  }
  S.sfxPresets = st.sfxPresets ?? S.sfxPresets;
  S.externalStyles = st.externalStyles ?? S.externalStyles;
  renderStudioSounds();
  enhanceAllSelects();
  renderExportState();
  renderAssetsAndVersions();
  S.chatToBottom = true;
  if (!S.source || (S.source.type === "live" && !S.entries.includes(S.source.entry)) || (S.source.type === "file" && !S.videos.some((v) => v.path === S.source.path))) {
    S.source = S.entries.length ? { type: "live", entry: S.entries[0] } : S.videos.length ? { type: "file", path: S.videos[0].path } : null;
    mountSource({ keepTime: false });
  } else renderSources();
  renderSessionPick();
  renderAi();
  renderActivity();
  renderChat();
}

function connect() {
  const es = new EventSource(`/api/events?t=${TOKEN}`);
  let dropped = false;
  es.onerror = () => (dropped = true);
  es.onopen = () => dropped && ((dropped = false), void load());
  es.addEventListener("session", (m) => {
    S.session = JSON.parse(m.data);
    S.waiting = false;
    renderSessionPick();
    renderAi();
    renderActivity();
    renderChat();
  });
  es.addEventListener("events", (m) => {
    const d = JSON.parse(m.data);
    if (d.id !== S.session.id) return;
    S.session.events.push(...d.events);
    if (S.session.events.length > 1500) S.session.events.splice(0, S.session.events.length - 1500);
    S.session.lastTs = d.lastTs;
    if (d.title) S.session.title = d.title;
    if (d.events.some((e) => e.kind === "turn-end")) S.waiting = false;
    renderActivity();
    if (d.events.some((e) => e.kind === "text" || e.kind === "prompt")) renderChat();
  });
  es.addEventListener("sessions", (m) => {
    S.sessions = JSON.parse(m.data);
    renderSessionPick();
  });
  es.addEventListener("run", (m) => {
    S.run = JSON.parse(m.data);
    if (S.run.active) S.waiting = false;
    renderActivity();
  });
  es.addEventListener("notes", (m) => {
    S.notes = JSON.parse(m.data);
    renderChat();
    renderPins();
    renderUsage();
  });
  es.addEventListener("settings", (m) => {
    S.settings = JSON.parse(m.data);
    renderAi();
    renderActivity();
  });
  es.addEventListener("waiting", () => {
    S.waiting = true;
    renderComposer();
    renderChat();
  });
  es.addEventListener("project", (m) => {
    const fresh = applyProject(JSON.parse(m.data));
    renderSources();
    renderAssetsAndVersions();
    if (!S.source && (S.entries.length || S.videos.length)) {
      S.source = S.entries.length ? { type: "live", entry: S.entries[0] } : { type: "file", path: S.videos[0].path };
      mountSource({ keepTime: false });
    } else if (fresh && !(S.source?.type === "file" && S.source.path === fresh.path)) {
      toast(`New render: ${base(fresh.path)}`, "Watch it", () => setSource({ type: "file", path: fresh.path }), 30000);
    } else if (fresh && S.source?.type === "file" && S.source.path === fresh.path) {
      mountSource();
      flash("The render was updated");
    }
  });
  es.addEventListener("files", (m) => onFilesChanged(JSON.parse(m.data).changed));
  es.addEventListener("edl", (m) => {
    S.edl = JSON.parse(m.data);
    renderTimeline();
  });
  es.addEventListener("versions", (m) => {
    S.edlVersions = JSON.parse(m.data);
    renderAssetsAndVersions();
  });
  es.addEventListener("history", (m) => {
    S.history = JSON.parse(m.data);
    renderHistoryBtns();
  });
  es.addEventListener("thumbs", (m) => {
    S.thumbs = JSON.parse(m.data);
    renderThumbsUi();
    renderInlineWipe();
  });
  es.addEventListener("studio", (m) => {
    const d = JSON.parse(m.data);
    if (d.kind === "research") S.research = d.list;
    else S.scripts = d.list;
    renderStudioDocs();
  });
  es.addEventListener("audio", (m) => {
    S.audioFiles = JSON.parse(m.data);
    renderAudioLib();
  });
  es.addEventListener("overlays", (m) => {
    S.overlayFiles = JSON.parse(m.data);
    renderOverlaysView();
  });
  es.addEventListener("kits", (m) => {
    S.kits = JSON.parse(m.data);
    renderKits();
  });
  es.addEventListener("ui-reload", () => location.reload());
  es.addEventListener("autopilot", (m) => {
    S.autopilot = JSON.parse(m.data);
    renderAutopilot();
  });
  es.addEventListener("analysis", (m) => {
    S.analysis = JSON.parse(m.data);
    renderTimeline();
  });
  es.addEventListener("analyze", (m) => {
    const p = JSON.parse(m.data);
    if (p.error) {
      $("edlSummary").textContent = "Analysis failed";
      toast(`Analysis failed: ${p.error}`, null, null, 6000);
    } else if (p.stage === "done") {
      toast("Auto-edit ready! Live EDL preview active.", null, null, 5000);
    } else if (p.pct != null) {
      $("edlSummary").textContent = `Analyzing… ${p.pct}%`;
    }
  });
  es.addEventListener("render", (m) => {
    S.render = JSON.parse(m.data);
    renderExportState();
  });
}

// ---- Custom dropdown menus replacing native <select> popups ----
let openMenu = null;
function closeCustomMenu() {
  if (openMenu) {
    openMenu.remove();
    openMenu = null;
  }
}
document.addEventListener("pointerdown", (e) => {
  if (openMenu && !openMenu.contains(e.target) && !e.target.closest?.(".cselect-btn")) closeCustomMenu();
});
window.addEventListener("resize", closeCustomMenu);

function syncCustomSelect(sel) {
  if (!sel || sel.dataset.customInit) {
    const btn = sel?._cbtn;
    if (btn) {
      const opt = sel.options[sel.selectedIndex];
      btn.querySelector("span").textContent = opt?.textContent ?? "";
      btn.disabled = sel.disabled;
    }
    return;
  }
  sel.dataset.customInit = "1";
  sel.style.display = "none";
  const wrap = document.createElement("div");
  wrap.className = "cselect" + (sel.classList.contains("sfx-pick") ? " sm" : "");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "cselect-btn";
  btn.title = sel.title || "";
  btn.innerHTML = `<span></span><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>`;
  sel._cbtn = btn;
  wrap.appendChild(btn);
  sel.after(wrap);

  const updateLabel = () => {
    const opt = sel.options[sel.selectedIndex] ?? sel.options[0];
    btn.querySelector("span").textContent = opt?.textContent ?? "—";
    btn.disabled = sel.disabled || !sel.options.length;
  };
  updateLabel();
  new MutationObserver(updateLabel).observe(sel, { childList: true, attributes: true, attributeFilter: ["disabled"] });
  sel.addEventListener("change", updateLabel);

  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (sel.disabled) return;
    const wasThis = openMenu?._sel === sel;
    closeCustomMenu();
    if (wasThis) return;
    const menu = document.createElement("div");
    menu.className = "cselect-menu";
    menu._sel = sel;
    for (const opt of sel.options) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "cselect-opt" + (opt.value === sel.value ? " active" : "");
      item.innerHTML = `<span>${esc(opt.textContent)}</span>${opt.value === sel.value ? `<span class="chk-m">✓</span>` : ""}`;
      item.addEventListener("click", () => {
        sel.value = opt.value;
        updateLabel();
        closeCustomMenu();
        sel.dispatchEvent(new Event("change", { bubbles: true }));
      });
      menu.appendChild(item);
    }
    document.body.appendChild(menu);
    const r = btn.getBoundingClientRect();
    const mw = Math.max(r.width, 180);
    menu.style.minWidth = `${mw}px`;
    const left = Math.min(window.innerWidth - mw - 8, Math.max(8, r.left));
    const top = r.bottom + 260 > window.innerHeight ? Math.max(8, r.top - Math.min(280, menu.offsetHeight) - 6) : r.bottom + 6;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    openMenu = menu;
  });
}

function enhanceAllSelects() {
  document.querySelectorAll("select").forEach(syncCustomSelect);
}
enhanceAllSelects();

// ---- Undo / Redo, Frame Capture, & Pre-Export Checks ----
function renderHistoryBtns() {
  $("undoBtn").disabled = !S.history?.canUndo;
  $("redoBtn").disabled = !S.history?.canRedo;
}
$("undoBtn").addEventListener("click", () => void api("/api/edl/undo", {}));
$("redoBtn").addEventListener("click", () => void api("/api/edl/redo", {}));
document.addEventListener("keydown", (e) => {
  if (e.target.closest?.("textarea, input, select")) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
    e.preventDefault();
    if (S.history?.canUndo) void api("/api/edl/undo", {});
  } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
    e.preventDefault();
    if (S.history?.canRedo) void api("/api/edl/redo", {});
  }
});

$("captureBtn").addEventListener("click", async () => {
  if (!S.video || !S.w || !S.h) return toast("Play or load a video to capture a frame.", null, null, 3000);
  const c = document.createElement("canvas");
  c.width = S.w;
  c.height = S.h;
  c.getContext("2d").drawImage(S.video, 0, 0, S.w, S.h);
  const res = await api("/api/capture-frame", { picture: c.toDataURL("image/png") });
  if (res.picture) toast(`Saved frame: ${base(res.picture)}`, "Open", () => window.open(`/p/${encPath(res.picture)}`, "_blank"), 6000);
});

async function refreshChecks() {
  const res = await api("/api/checks", { video: S.source?.path, duration: S.dur });
  const rawStr = S.dur ? fmt(S.dur).replace(/\.0$/, "") : "0:00";
  const eff = S.edl?.video === S.source?.path && S.edl.segments?.length
    ? S.edl.segments.reduce((a, s) => (s.action === "cut" ? a : a + (s.end - s.start) / (s.speed || 1)), 0)
    : S.dur;
  $("compareStats").textContent = S.dur ? `Before: ${rawStr} → After: ${fmt(eff).replace(/\.0$/, "")}` : "";
  const list = $("checksList");
  list.innerHTML = (res.checks ?? [])
    .map(
      (c, idx) => `<div class="check-card ${c.level}">
        <div class="ctitle"><span>${esc(c.title)}</span>${c.fix ? `<button class="btn ghost sm" data-fix="${idx}">Fix</button>` : ""}</div>
        <div class="cdetail">${esc(c.detail)}</div>
      </div>`,
    )
    .join("");
  list.querySelectorAll("[data-fix]").forEach((b) =>
    b.addEventListener("click", async () => {
      const fix = res.checks[Number(b.dataset.fix)]?.fix;
      if (!fix) return;
      if (fix.kind === "auto-edit") await api("/api/analyze", { video: S.source?.path, autoEdit: true, targetMinutes: fix.targetMinutes, speedFactor: fix.speedFactor });
      else if (fix.kind === "analyze") await api("/api/analyze", { video: S.source?.path });
      else if (fix.kind === "cut-range") await api("/api/edl/range", { video: S.source?.path, duration: S.dur, start: fix.start, end: fix.end, action: "cut", speed: 1, label: fix.label });
      else if (fix.kind === "enable-norm") {
        $("expNorm").checked = true;
        toast("Enabled -14 LUFS loudness normalization in Export.", null, null, 4000);
      }
      setTimeout(refreshChecks, 400);
    }),
  );
}
document.querySelectorAll(".rtab").forEach((b) =>
  b.addEventListener("click", () => {
    const tab = b.dataset.rtab;
    document.querySelectorAll(".rtab").forEach((x) => x.classList.toggle("active", x.dataset.rtab === tab));
    $("aiPane").hidden = tab !== "chat";
    $("checksPane").hidden = tab !== "checks";
    if (tab === "checks") void refreshChecks();
  }),
);
$("runChecksBtn").addEventListener("click", () => void refreshChecks());
$("hdrHistoryBtn").addEventListener("click", () => setRail("history"));
$("hdrThumbsBtn").addEventListener("click", () => setMainView("thumbs"));
$("hdrChecksBtn").addEventListener("click", () => document.querySelector('.rtab[data-rtab="checks"]')?.click());

// ---- Thumbnail Studio ----
let thumbImg = null;
function drawThumbCanvas() {
  const c = $("thumbCanvas");
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  if (thumbImg) {
    ctx.save();
    ctx.filter = `saturate(${$("thSat").value}%) contrast(108%)`;
    ctx.drawImage(thumbImg, 0, 0, c.width, c.height);
    ctx.restore();
  } else {
    ctx.fillStyle = "#111";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#666";
    ctx.font = "600 32px Geist, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Extract Top Frames or Click Use Current Frame", c.width / 2, c.height / 2);
  }
  const badge = $("thBadge").value.trim();
  if (badge) {
    ctx.font = "800 34px Geist, sans-serif";
    const w = ctx.measureText(badge).width + 36;
    ctx.fillStyle = "#ff5a36";
    ctx.beginPath();
    ctx.roundRect(36, 36, w, 54, 12);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(badge, 54, 64);
  }
  const title = $("thTitle").value.trim();
  if (title) {
    const sz = Number($("thSize").value) || 96;
    const font = $("thFont")?.value || "Archivo Black";
    ctx.font = `900 ${sz}px "${font}", Impact, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(8, sz * 0.14);
    ctx.strokeStyle = "#000";
    ctx.strokeText(title, c.width / 2, c.height - 46, c.width - 80);
    ctx.fillStyle = $("thColor").value || "#ffe600";
    ctx.fillText(title, c.width / 2, c.height - 46, c.width - 80);
  }
}
function loadThumbSrc(src) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => ((thumbImg = img), drawThumbCanvas());
  img.src = src;
}
function renderThumbsUi() {
  const cands = (S.thumbs ?? []).filter((t) => !t.isFinal);
  const finals = (S.thumbs ?? []).filter((t) => t.isFinal);
  $("thumbCands").innerHTML = cands.map((t) => `<img src="/p/${encPath(t.path)}?v=${t.mtime}" data-src="/p/${encPath(t.path)}" title="Click to load into editor" />`).join("");
  $("savedThumbs").innerHTML = finals.map((t) => `<img src="/p/${encPath(t.path)}?v=${t.mtime}" data-src="/p/${encPath(t.path)}" title="${esc(t.name)}" />`).join("");
  $("thumbCands").querySelectorAll("img").forEach((im) => im.addEventListener("click", () => loadThumbSrc(im.dataset.src)));
  $("savedThumbs").querySelectorAll("img").forEach((im) => im.addEventListener("click", () => window.open(im.dataset.src, "_blank")));
}
["thTitle", "thBadge", "thColor", "thSize", "thSat", "thFont"].forEach((id) => $(id)?.addEventListener("input", drawThumbCanvas));
$("thFont")?.addEventListener("change", drawThumbCanvas);
$("extractCandsBtn").addEventListener("click", async () => {
  if (S.source?.type !== "file") return toast("Select a video file first.", null, null, 3000);
  toast("Extracting top action frames…", null, null, 4000);
  const res = await api("/api/thumbs/extract", { video: S.source.path });
  if (res.candidates?.[0]) loadThumbSrc(`/p/${encPath(res.candidates[0].path)}?v=${Date.now()}`);
});
$("useCurrentFrameBtn").addEventListener("click", () => {
  if (!S.video || !S.w) return toast("Load a video first.", null, null, 3000);
  const c = document.createElement("canvas");
  c.width = 1280;
  c.height = 720;
  c.getContext("2d").drawImage(S.video, 0, 0, 1280, 720);
  loadThumbSrc(c.toDataURL("image/png"));
});
$("saveThumbBtn").addEventListener("click", async () => {
  const res = await api("/api/thumbs/save", { label: $("thTitle").value || "thumb", picture: $("thumbCanvas").toDataURL("image/png") });
  if (res.saved) toast(`Saved thumbnail: ${res.saved.name}`, null, null, 4000);
});
$("dlThumbBtn").addEventListener("click", () => {
  const a = document.createElement("a");
  a.download = `${($("thTitle").value || "thumbnail").replace(/\W+/g, "_")}.png`;
  a.href = $("thumbCanvas").toDataURL("image/png");
  a.click();
});
$("aiThumbBtn").addEventListener("click", () => {
  void sendNote(
    `Suggest 5 viral YouTube thumbnail concepts (3-4 word hook text + badge + color vibe) for "${base(S.source?.path || S.folder)}" and optionally generate a custom thumbnail image in .final-phase-lite/thumbs/.`,
    { anyMoment: true },
  );
});
drawThumbCanvas();

// ---- Script Engine & Research ----
let curScriptId = null;
let curResId = null;
function renderStudioDocs() {
  const sl = $("scriptsList");
  sl.innerHTML = (S.scripts ?? []).map((d) => `<div class="doc-item ${d.id === curScriptId ? "active" : ""}" data-id="${d.id}"><span>${esc(d.title || "Untitled")}</span><button class="link" data-del="${d.id}">✕</button></div>`).join("") || `<div class="empty-msg">No scripts yet.</div>`;
  sl.querySelectorAll(".doc-item").forEach((el) =>
    el.addEventListener("click", (e) => {
      if (e.target.dataset.del) return void api("/api/studio/delete", { kind: "scripts", id: e.target.dataset.del });
      const d = S.scripts.find((x) => x.id === el.dataset.id);
      if (d) ((curScriptId = d.id), ($("scTitle").value = d.title || ""), ($("scStyle").value = d.style || ""), ($("scBody").value = d.body || ""), renderStudioDocs());
    }),
  );

  const rl = $("researchList");
  rl.innerHTML = (S.research ?? []).map((d) => `<div class="doc-item ${d.id === curResId ? "active" : ""}" data-id="${d.id}"><span>${esc(d.topic || "Untitled")}</span><button class="link" data-del="${d.id}">✕</button></div>`).join("") || `<div class="empty-msg">No research briefs yet.</div>`;
  rl.querySelectorAll(".doc-item").forEach((el) =>
    el.addEventListener("click", (e) => {
      if (e.target.dataset.del) return void api("/api/studio/delete", { kind: "research", id: e.target.dataset.del });
      const d = S.research.find((x) => x.id === el.dataset.id);
      if (d) ((curResId = d.id), ($("rsTopic").value = d.topic || ""), ($("rsGoal").value = d.goal || ""), ($("rsBody").value = d.body || ""), renderStudioDocs());
    }),
  );
}
$("newScriptBtn").addEventListener("click", () => ((curScriptId = null), ($("scTitle").value = ""), ($("scBody").value = ""), renderStudioDocs()));
$("saveScriptBtn").addEventListener("click", async () => {
  const res = await api("/api/studio/save", { kind: "scripts", doc: { id: curScriptId, title: $("scTitle").value, style: $("scStyle").value, body: $("scBody").value } });
  if (res.doc) ((curScriptId = res.doc.id), toast("Script saved.", null, null, 3000));
});
$("genScriptBtn").addEventListener("click", () => {
  const title = $("scTitle").value.trim() || base(S.source?.path || S.folder);
  const style = $("scStyle").value.trim();
  const resNote = $("rsBody").value.trim();
  void sendNote(`Write a packaging-first, de-slopped YouTube script for "${title}" (${style}).${resNote ? `\nResearch context:\n${resNote.slice(0, 1200)}` : ""}\nSave it or reply with the full script.`, { anyMoment: true });
});
$("scriptToVideoBtn").addEventListener("click", () => {
  if (!$("scBody").value.trim()) return toast("Write or paste a script first.", null, null, 3000);
  void sendNote(`Turn this script into a HyperFrames index.html composition with animated captions and timing:\n\n${$("scBody").value.slice(0, 2500)}`, { anyMoment: true });
});

$("newResBtn").addEventListener("click", () => ((curResId = null), ($("rsTopic").value = ""), ($("rsBody").value = ""), renderStudioDocs()));
$("saveResBtn").addEventListener("click", async () => {
  const res = await api("/api/studio/save", { kind: "research", doc: { id: curResId, topic: $("rsTopic").value, goal: $("rsGoal").value, body: $("rsBody").value } });
  if (res.doc) ((curResId = res.doc.id), toast("Research brief saved.", null, null, 3000));
});
$("genResBtn").addEventListener("click", () => {
  const topic = $("rsTopic").value.trim() || base(S.source?.path || S.folder);
  const goal = $("rsGoal").value.trim();
  void sendNote(`Research "${topic}" (${goal}) using web search and give me sourced angles, viral title ideas, and hooks.`, { anyMoment: true });
});
$("resToScriptBtn").addEventListener("click", () => {
  $("scTitle").value = $("rsTopic").value;
  setMainView("scripts");
  toast("Research linked — click Generate with AI to draft the script.", null, null, 4000);
});

// ---- Local Voiceover, TTS & Audio Upload ----
let mediaRec = null;
let recChunks = [];
$("recStartBtn").addEventListener("click", async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recChunks = [];
    mediaRec = new MediaRecorder(stream);
    mediaRec.ondataavailable = (e) => e.data.size && recChunks.push(e.data);
    mediaRec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(recChunks, { type: "audio/webm" });
      const reader = new FileReader();
      reader.onload = async () => {
        const res = await api("/api/audio/upload", { filename: "voiceover.webm", dataUrl: reader.result });
        if (res.saved) toast(`Saved voiceover: ${res.saved.name}`, null, null, 4000);
      };
      reader.readAsDataURL(blob);
    };
    mediaRec.start();
    $("recStartBtn").disabled = true;
    $("recStopBtn").disabled = false;
    $("recStatus").textContent = "Recording…";
  } catch (e) {
    toast(`Mic error: ${e.message}`, null, null, 5000);
  }
});
$("recStopBtn").addEventListener("click", () => {
  mediaRec?.stop();
  $("recStartBtn").disabled = false;
  $("recStopBtn").disabled = true;
  $("recStatus").textContent = "Saving…";
});
$("ttsGenBtn").addEventListener("click", async () => {
  const text = $("ttsText").value.trim();
  if (!text) return toast("Enter narration text first.", null, null, 3000);
  const res = await api("/api/audio/tts", { text, rate: Number($("ttsRate").value) });
  if (res.error) toast(res.error, null, null, 5000);
  else toast(`Generated TTS: ${res.saved.name}`, null, null, 4000);
});
$("audioUploadInput").addEventListener("change", (e) => {
  const f = e.target.files?.[0];
  e.target.value = "";
  if (!f) return;
  const r = new FileReader();
  r.onload = async () => {
    const res = await api("/api/audio/upload", { filename: f.name, dataUrl: r.result });
    if (res.saved) toast(`Uploaded: ${res.saved.name}`, null, null, 4000);
  };
  r.readAsDataURL(f);
});
$("audioUrlBtn")?.addEventListener("click", async () => {
  const url = ($("audioUrlInput")?.value || "").trim();
  if (!url) return toast("Paste a direct audio URL first.", null, null, 2500);
  $("audioUrlBtn").disabled = true;
  try {
    const res = await api("/api/audio/import-url", { url });
    if (res.error) return toast(res.error, null, null, 3500);
    $("audioUrlInput").value = "";
    toast(`Imported: ${res.saved?.name || "audio"}`, null, null, 3500);
  } finally {
    $("audioUrlBtn").disabled = false;
  }
});
let miPreviewAudio = null;
async function runMyInstantsSearch() {
  const btn = $("miSearchBtn");
  const box = $("miResults");
  if (!box) return;
  const query = ($("miSearchInput")?.value || "").trim();
  if (btn) btn.disabled = true;
  box.innerHTML = `<div class="empty-msg">Searching Myinstants…</div>`;
  try {
    const res = await api("/api/audio/myinstants", { query });
    if (res.error) {
      box.innerHTML = `<div class="empty-msg">${esc(res.error)}</div>`;
      return;
    }
    const items = res.items ?? [];
    box.innerHTML = items.length
      ? items
          .map(
            (it, i) => `<div class="audio-row">
              <span><b>${esc(it.title)}</b></span>
              <div class="sv-actions">
                <button class="btn ghost sm" data-mi-play="${i}">▶</button>
                <button class="btn primary sm" data-mi-add="${i}">+ Cache &amp; Timeline</button>
              </div>
            </div>`,
          )
          .join("")
      : `<div class="empty-msg">No meme sounds found for "${esc(query)}".</div>`;
    box.querySelectorAll("[data-mi-play]").forEach((b) =>
      b.addEventListener("click", () => {
        const it = items[Number(b.dataset.miPlay)];
        if (!it) return;
        try { miPreviewAudio?.pause(); } catch {}
        miPreviewAudio = new Audio(it.url);
        void miPreviewAudio.play().catch(() => toast("Could not preview sound.", null, null, 2500));
      }),
    );
    box.querySelectorAll("[data-mi-add]").forEach((b) =>
      b.addEventListener("click", async () => {
        const it = items[Number(b.dataset.miAdd)];
        if (!it) return;
        b.disabled = true;
        try {
          const res2 = await api("/api/audio/import-url", { url: it.url, label: it.title });
          if (res2.error) return toast(res2.error, null, null, 3500);
          if (S.source?.type === "file" && res2.saved?.path) {
            await api("/api/edl/sfx", { video: S.source.path, duration: S.dur, time: S.t, filePath: res2.saved.path, label: it.title });
            toast(`Cached & placed "${it.title}" at ${fmt(S.t)}`, null, null, 3500);
          } else {
            toast(`Cached "${it.title}" in Project Audio Library.`, null, null, 3500);
          }
        } finally {
          b.disabled = false;
        }
      }),
    );
  } finally {
    if (btn) btn.disabled = false;
  }
}
$("miSearchBtn")?.addEventListener("click", () => void runMyInstantsSearch());
$("miSearchInput")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") void runMyInstantsSearch();
});
document.querySelectorAll("#audioTabs .scat").forEach((b) =>
  b.addEventListener("click", () => {
    const tab = b.dataset.atab;
    document.querySelectorAll("#audioTabs .scat").forEach((x) => x.classList.toggle("active", x.dataset.atab === tab));
    document.querySelectorAll(".audio-pane").forEach((p) => { p.hidden = p.dataset.apane !== tab; });
    if (tab === "meme" && !$("miResults")?.children.length) void runMyInstantsSearch();
  }),
);
function renderAudioLib() {
  const el = $("audioLibList");
  const cnt = $("projAudioCount");
  if (cnt) cnt.textContent = (S.audioFiles ?? []).length ? `(${S.audioFiles.length})` : "";
  el.innerHTML = (S.audioFiles ?? []).length
    ? S.audioFiles
        .map(
          (a) => `<div class="audio-row">
            <span>${esc(a.name)}</span>
            <audio controls src="/p/${encPath(a.path)}"></audio>
            <button class="btn ghost sm" data-place="${esc(a.path)}" data-name="${esc(a.name)}">+ Timeline</button>
          </div>`,
        )
        .join("")
    : `<div class="empty-msg">No voiceovers or custom audio files yet.</div>`;
  el.querySelectorAll("[data-place]").forEach((b) =>
    b.addEventListener("click", async () => {
      if (S.source?.type !== "file") return toast("Open a video in Editor first.", null, null, 3000);
      await api("/api/edl/sfx", { video: S.source.path, duration: S.dur, time: S.t, filePath: b.dataset.place, label: b.dataset.name });
      toast(`Placed ${b.dataset.name} at ${fmt(S.t)}`, null, null, 3000);
    }),
  );
}

// ---- GIFs & Meme Overlays Studio ----
if ($("giphyKeyInput")) $("giphyKeyInput").value = localStorage.getItem("fpl_giphy_key") || "";
$("giphyKeyInput")?.addEventListener("change", (e) => {
  localStorage.setItem("fpl_giphy_key", (e.target.value || "").trim());
});
function bindOverlayCardPreview(container) {
  container?.querySelectorAll(".ovl-card").forEach((card) => {
    const thumb = card.querySelector(".ovl-thumb");
    const img = thumb?.querySelector("img");
    if (!thumb || !img) return;
    if (!thumb.querySelector(".ovl-hover-pill")) {
      const pill = document.createElement("span");
      pill.className = "ovl-hover-pill";
      pill.textContent = card.dataset.kind === "gif" ? "↻ Replay · Click Zoom" : "🔍 Preview";
      thumb.appendChild(pill);
    }
    card.addEventListener("mouseenter", () => {
      if (card.dataset.kind !== "gif") return;
      const src = img.dataset.src || img.src;
      img.dataset.src = src;
      img.src = "";
      img.src = src;
    });
    thumb.addEventListener("click", () => {
      $("sampleTitle").textContent = card.querySelector("h4")?.textContent || "Overlay Preview";
      try { $("sampleVideo").pause(); } catch {}
      $("sampleVideo").hidden = true;
      $("sampleImg").hidden = false;
      $("sampleImg").src = img.dataset.src || img.src;
      $("sampleModal").hidden = false;
    });
  });
}
async function runOverlaySearch() {
  const btn = $("ovlSearchBtn");
  const box = $("ovlSearchResults");
  if (!box) return;
  const query = ($("ovlSearchInput")?.value || "").trim();
  const tag = $("ovlTagPick")?.value || "reactions";
  const giphyKey = ($("giphyKeyInput")?.value || "").trim();
  if (btn) btn.disabled = true;
  box.innerHTML = `<div class="empty-msg">Searching memes &amp; GIFs…</div>`;
  try {
    const res = await api("/api/overlays/search", { query, tag, giphyKey });
    if (res.error) {
      box.innerHTML = `<div class="empty-msg">${esc(res.error)}</div>`;
      return;
    }
    const items = res.items ?? [];
    box.innerHTML = items.length
      ? items
          .map(
            (it, i) => `<div class="ovl-card" data-kind="${it.kind === "gif" ? "gif" : "image"}">
              <div class="ovl-thumb"><img src="${esc(it.thumbUrl || it.url)}" loading="lazy" alt="${esc(it.title)}" /></div>
              <div class="ovl-meta">
                <span class="meta">${esc(it.source || "MEME")} · ${it.kind === "gif" ? "GIF" : "IMG"}</span>
                <h4 title="${esc(it.title)}">${esc(it.title)}</h4>
                <div class="sv-actions">
                  <button class="btn primary sm" data-ovl-add="${i}">+ Cache &amp; Timeline</button>
                </div>
              </div>
            </div>`,
          )
          .join("")
      : `<div class="empty-msg">No memes/GIFs matched "${esc(query)}". Clear search to shuffle ${esc(tag)}.</div>`;
    box.querySelectorAll("[data-ovl-add]").forEach((b) =>
      b.addEventListener("click", async () => {
        const it = items[Number(b.dataset.ovlAdd)];
        if (!it) return;
        b.disabled = true;
        try {
          const res2 = await api("/api/overlays/import-url", { url: it.url, label: it.title });
          if (res2.error) return toast(res2.error, null, null, 3500);
          if (S.source?.type === "file" && res2.saved?.path) {
            await api("/api/edl/overlay", { video: S.source.path, duration: S.dur, time: S.t, path: res2.saved.path, label: it.title });
            toast(`Cached & placed "${it.title}" at ${fmt(S.t)}`, null, null, 3500);
          } else {
            toast(`Cached "${it.title}" in Project Overlays.`, null, null, 3500);
          }
        } finally {
          b.disabled = false;
        }
      }),
    );
    bindOverlayCardPreview(box);
  } finally {
    if (btn) btn.disabled = false;
  }
}
$("ovlSearchBtn")?.addEventListener("click", () => void runOverlaySearch());
$("ovlSearchInput")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") void runOverlaySearch();
});
document.querySelectorAll("#ovlTabs .scat").forEach((b) =>
  b.addEventListener("click", () => {
    const tab = b.dataset.otab;
    document.querySelectorAll("#ovlTabs .scat").forEach((x) => x.classList.toggle("active", x.dataset.otab === tab));
    document.querySelectorAll(".audio-pane[data-opane]").forEach((p) => { p.hidden = p.dataset.opane !== tab; });
    if (tab === "search" && !$("ovlSearchResults")?.children.length) void runOverlaySearch();
  }),
);
$("ovlUploadInput")?.addEventListener("change", (e) => {
  const f = e.target.files?.[0];
  e.target.value = "";
  if (!f) return;
  const r = new FileReader();
  r.onload = async () => {
    const res = await api("/api/overlays/upload", { filename: f.name, dataUrl: r.result });
    if (res.saved) toast(`Uploaded overlay: ${res.saved.name}`, null, null, 3500);
  };
  r.readAsDataURL(f);
});
$("ovlUrlBtn")?.addEventListener("click", async () => {
  const url = ($("ovlUrlInput")?.value || "").trim();
  if (!url) return toast("Paste a direct GIF or image URL first.", null, null, 2500);
  $("ovlUrlBtn").disabled = true;
  try {
    const res = await api("/api/overlays/import-url", { url });
    if (res.error) return toast(res.error, null, null, 3500);
    $("ovlUrlInput").value = "";
    toast(`Imported overlay: ${res.saved?.name || "overlay"}`, null, null, 3500);
  } finally {
    $("ovlUrlBtn").disabled = false;
  }
});
function starterOvlSvg(p) {
  return `<svg viewBox="0 0 420 120" xmlns="http://www.w3.org/2000/svg"><rect x="8" y="10" width="404" height="100" rx="22" fill="${p.bg}" stroke="${p.stroke}" stroke-width="5"/><text x="210" y="75" text-anchor="middle" font-family="Impact,sans-serif" font-size="44" font-weight="900" fill="${p.fg}">${esc(p.text)}</text></svg>`;
}
function renderStarterOvlPng(p) {
  try {
    const c = document.createElement("canvas");
    c.width = 420;
    c.height = 120;
    const ctx = c.getContext("2d");
    ctx.fillStyle = p.bg;
    ctx.beginPath();
    ctx.roundRect(8, 10, 404, 100, 22);
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = p.stroke;
    ctx.stroke();
    ctx.font = "900 44px Impact, 'Archivo Black', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = p.fg;
    ctx.fillText(p.text, 210, 63);
    return c.toDataURL("image/png");
  } catch {
    return null;
  }
}
function renderOverlaysView() {
  const sEl = $("starterOvlList");
  const pEl = $("projOvlList");
  const cnt = $("projOvlCount");
  const allProj = [...(S.overlayFiles ?? []), ...(S.projectOverlays ?? [])];
  if (cnt) cnt.textContent = allProj.length ? `(${allProj.length})` : "";
  if (sEl) {
    sEl.innerHTML = (S.starterOverlays ?? [])
      .map(
        (p) => `<div class="ovl-card">
          <div class="ovl-thumb">${starterOvlSvg(p)}</div>
          <div class="ovl-meta">
            <span class="meta">${esc(p.category)}</span>
            <h4>${esc(p.title)}</h4>
            <div class="sv-actions">
              <button class="btn primary sm" data-add-starter-ovl="${esc(p.id)}">+ Timeline</button>
            </div>
          </div>
        </div>`,
      )
      .join("");
    sEl.querySelectorAll("[data-add-starter-ovl]").forEach((b) =>
      b.addEventListener("click", async () => {
        b.disabled = true;
        try {
          const p = (S.starterOverlays ?? []).find((x) => x.id === b.dataset.addStarterOvl);
          const picture = p ? renderStarterOvlPng(p) : null;
          const res = await api("/api/overlays/starter", { id: b.dataset.addStarterOvl, picture });
          if (res.error) return toast(res.error, null, null, 3500);
          if (S.source?.type === "file" && res.saved?.path) {
            await api("/api/edl/overlay", { video: S.source.path, duration: S.dur, time: S.t, path: res.saved.path, label: res.saved.title || res.saved.name });
            toast(`Placed ${res.saved.title || res.saved.name} at ${fmt(S.t)}`, null, null, 3000);
          } else {
            toast(`Saved ${res.saved?.name} to Project Overlays.`, null, null, 3000);
          }
        } finally {
          b.disabled = false;
        }
      }),
    );
  }
  if (pEl) {
    pEl.innerHTML = allProj.length
      ? allProj
          .map(
            (o) => `<div class="ovl-card" data-kind="${o.kind === "gif" ? "gif" : "image"}">
              <div class="ovl-thumb"><img src="/p/${encPath(o.path)}" loading="lazy" alt="${esc(o.name || base(o.path))}" /></div>
              <div class="ovl-meta">
                <span class="meta">${o.kind === "gif" ? "GIF" : "IMAGE"}</span>
                <h4>${esc(o.name || base(o.path))}</h4>
                <div class="sv-actions">
                  <button class="btn primary sm" data-place-ovl="${esc(o.path)}" data-lbl="${esc(o.name || base(o.path))}">+ Timeline</button>
                </div>
              </div>
            </div>`,
          )
          .join("")
      : `<div class="empty-msg">No GIFs or images yet. Upload one or import from URL above.</div>`;
    pEl.querySelectorAll("[data-place-ovl]").forEach((b) =>
      b.addEventListener("click", async () => {
        if (S.source?.type !== "file") return toast("Open a video in Editor first.", null, null, 3000);
        await api("/api/edl/overlay", { video: S.source.path, duration: S.dur, time: S.t, path: b.dataset.placeOvl, label: b.dataset.lbl });
        toast(`Placed ${b.dataset.lbl} on Overlays at ${fmt(S.t)}`, null, null, 3000);
      }),
    );
    bindOverlayCardPreview(pEl);
  }
}

// ---- Before / After Wipe ----
function updateWipeImgs() {
  const a = $("wipeA").value;
  const b = $("wipeB").value;
  if (a) $("wipeImgA").src = `/p/${encPath(a)}`;
  if (b) $("wipeImgB").src = `/p/${encPath(b)}`;
}
$("wipeBtn").addEventListener("click", () => {
  const imgs = (S.thumbs ?? []).map((t) => ({ path: t.path, name: t.name }));
  if (imgs.length < 2) {
    return toast("Need at least 2 thumbnails/captures (use Extract Top Frames or Camera button) to compare.", null, null, 5000);
  }
  const opts = imgs.map((i) => `<option value="${esc(i.path)}">${esc(i.name)}</option>`).join("");
  $("wipeA").innerHTML = opts;
  $("wipeB").innerHTML = opts;
  $("wipeB").selectedIndex = Math.min(1, imgs.length - 1);
  enhanceAllSelects();
  updateWipeImgs();
  $("wipeModal").hidden = false;
});
$("closeWipeBtn").addEventListener("click", () => ($("wipeModal").hidden = true));
$("wipeA").addEventListener("change", updateWipeImgs);
$("wipeB").addEventListener("change", updateWipeImgs);
$("wipeSlider").addEventListener("input", (e) => {
  const v = Number(e.target.value);
  $("wipeOver").style.clipPath = `inset(0 0 0 ${v}%)`;
  $("wipeLine").style.left = `${v}%`;
});

// ---- Local Style Bundles / Kits ----
let styleFilter = "all";
function renderKits() {
  const sg = $("stylesGrid");
  const el = $("kitsGrid");
  if (!el) return;
  const q = ($("styleSearchInput")?.value || "").trim().toLowerCase();
  if (sg) {
    const showPacing = styleFilter === "all" || styleFilter === "pacing";
    sg.hidden = !showPacing;
  }
  if (styleFilter === "pacing") {
    el.innerHTML = "";
    return;
  }
  const localHtml = (styleFilter === "all" || styleFilter === "kit" ? S.kits ?? [] : [])
    .filter((k) => !q || (k.name + " " + k.desc).toLowerCase().includes(q))
    .map(
      (k) => `<div class="style-card">
        <div class="style-art">${styleThumbSvg(k.id, k.badge || "KIT")}</div>
        <div class="style-body">
          <h3>${esc(k.name)}</h3>
          <p>${esc(k.desc)}</p>
          <div class="sv-actions" style="margin-top:6px">
            <button class="btn primary sm" data-apply-kit="${esc(k.id)}">Apply Kit</button>
            <button class="btn ghost sm" data-exp-kit="${esc(k.id)}">Export</button>
          </div>
        </div>
      </div>`,
    )
    .join("");
  const extHtml = (S.externalStyles ?? [])
    .filter((s) => (styleFilter === "all" || s.category === styleFilter) && (!q || (s.name + " " + s.desc + " " + s.badge).toLowerCase().includes(q)))
    .map(
      (s) => {
        const aspectTag = /360x640|9:16/i.test(s.badge || "") ? "9:16" : /960x400/i.test(s.badge || "") ? "Wide" : /1280x720|16:9/i.test(s.badge || "") ? "16:9" : "";
        return `<div class="style-card ext-style" data-ext-id="${esc(s.id)}">
        <div class="style-art">
          ${aspectTag ? `<span class="style-badge">${aspectTag}</span>` : ""}
          ${s.sampleUrl ? `<span class="style-badge right">▶ Sample</span>` : ""}
          ${s.stillUrl ? `<img src="${esc(s.stillUrl)}" loading="lazy" alt="${esc(s.name)}" />` : styleThumbSvg(s.id, s.badge)}
          ${s.loopUrl ? `<video src="${esc(s.loopUrl)}" muted loop playsinline preload="none"></video>` : ""}
        </div>
        <div class="style-body">
          <span class="meta">${esc(s.badge)}</span>
          <h3>${esc(s.name)}</h3>
          <p>${esc(s.desc)}</p>
          <div class="sv-actions" style="margin-top:6px">
            <button class="btn primary sm" data-use-style="${esc(s.id)}">Use with AI</button>
            ${s.sampleUrl ? `<button class="btn ghost sm" data-watch-sample="${esc(s.id)}">Watch Sample</button>` : ""}
            ${s.sheetUrl ? `<button class="btn ghost sm" data-view-sheet="${esc(s.id)}">Sheet</button>` : ""}
          </div>
        </div>
      </div>`;
      },
    )
    .join("");
  el.innerHTML = extHtml + localHtml;
  el.querySelectorAll(".ext-style").forEach((card) => {
    const vid = card.querySelector("video");
    if (!vid) return;
    card.addEventListener("mouseenter", () => { void vid.play().catch(() => {}); });
    card.addEventListener("mouseleave", () => { vid.pause(); vid.currentTime = 0; });
  });
  el.querySelectorAll("[data-use-style]").forEach((b) =>
    b.addEventListener("click", () => {
      const s = S.externalStyles.find((x) => x.id === b.dataset.useStyle);
      if (!s) return;
      setMainView("editor");
      void sendNote(s.promptRules, { anyMoment: true });
    }),
  );
  el.querySelectorAll("[data-watch-sample]").forEach((b) =>
    b.addEventListener("click", () => {
      const s = S.externalStyles.find((x) => x.id === b.dataset.watchSample);
      if (!s?.sampleUrl) return;
      $("sampleTitle").textContent = `${s.name} — Sample`;
      $("sampleImg").hidden = true;
      $("sampleVideo").hidden = false;
      $("sampleVideo").src = s.sampleUrl;
      $("sampleModal").hidden = false;
      void $("sampleVideo").play().catch(() => {});
    }),
  );
  el.querySelectorAll("[data-view-sheet]").forEach((b) =>
    b.addEventListener("click", () => {
      const s = S.externalStyles.find((x) => x.id === b.dataset.viewSheet);
      if (!s?.sheetUrl) return;
      $("sampleTitle").textContent = `${s.name} — Style Sheet`;
      $("sampleVideo").pause();
      $("sampleVideo").hidden = true;
      $("sampleImg").hidden = false;
      $("sampleImg").src = s.sheetUrl;
      $("sampleModal").hidden = false;
    }),
  );
  el.querySelectorAll("[data-apply-kit]").forEach((b) =>
    b.addEventListener("click", async () => {
      const res = await api("/api/kits/apply", { id: b.dataset.applyKit });
      if (res.kit) {
        toast(`Applied "${res.kit.name}" (index.html)`, null, null, 4000);
        setMainView("editor");
      }
    }),
  );
  el.querySelectorAll("[data-exp-kit]").forEach((b) =>
    b.addEventListener("click", () => {
      const k = (S.kits ?? []).find((x) => x.id === b.dataset.expKit);
      if (!k) return;
      const a = document.createElement("a");
      a.download = `${k.id}.json`;
      const url = URL.createObjectURL(new Blob([JSON.stringify(k, null, 2)], { type: "application/json" }));
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }),
  );
}
$("importKitInput")?.addEventListener("change", (e) => {
  const f = e.target.files?.[0];
  e.target.value = "";
  if (!f) return;
  f.text().then(async (txt) => {
    try {
      await api("/api/kits/save", { kit: JSON.parse(txt) });
      toast("Imported style kit.", null, null, 3000);
    } catch {
      toast("Invalid kit JSON.", null, null, 4000);
    }
  });
});
$("newKitBtn")?.addEventListener("click", () => {
  $("kitNameIn").value = "";
  $("kitRulesIn").value = "";
  $("kitModal").hidden = false;
  $("kitNameIn")?.focus();
});
const closeKitModal = () => ($("kitModal").hidden = true);
$("closeKitBtn")?.addEventListener("click", closeKitModal);
$("cancelKitBtn")?.addEventListener("click", closeKitModal);
$("saveKitConfirmBtn")?.addEventListener("click", async () => {
  const name = $("kitNameIn").value.trim();
  if (!name) return toast("Enter a kit name first.", null, null, 2500);
  const promptRules = $("kitRulesIn").value.trim();
  await api("/api/kits/save", { kit: { name, promptRules } });
  closeKitModal();
  toast(`Saved kit "${name}"`, null, null, 3000);
});

// ---- Local Autopilot Batch Queue ----
let apScanned = [];
function renderApFiles() {
  const el = $("apFiles");
  if (!el) return;
  el.innerHTML = apScanned.length
    ? apScanned
        .map((f) => `<label class="ap-row"><span><input type="checkbox" class="ap-chk" value="${esc(f.path)}" checked /> ${esc(f.name)}</span><span class="meta">${(f.size / 1e6).toFixed(0)} MB</span></label>`)
        .join("")
    : `<div class="empty-msg">Click Scan to list raw videos in the folder.</div>`;
}
function renderAutopilot() {
  const el = $("apQueue");
  if (!el) return;
  const q = S.autopilot?.queue ?? [];
  el.innerHTML = q.length
    ? q
        .map(
          (item) => `<div class="ap-row">
            <div><b>${esc(item.outputName)}</b><div class="meta">${esc(item.stage)}${item.error ? ` · ${esc(item.error)}` : ""}</div></div>
            <div class="ap-bar"><i style="width:${item.pct || 0}%"></i></div>
          </div>`,
        )
        .join("")
    : `<div class="empty-msg">Autopilot queue is empty.</div>`;
}
$("apScanBtn")?.addEventListener("click", async () => {
  const res = await api("/api/autopilot/scan", { folder: $("apFolder").value.trim() });
  apScanned = res.files ?? [];
  renderApFiles();
});
$("apStartBtn")?.addEventListener("click", async () => {
  const chosen = [...document.querySelectorAll(".ap-chk:checked")].map((c) => c.value);
  if (!chosen.length) return toast("Scan and select at least one video.", null, null, 3000);
  const [tm, sf] = ($("apPreset").value || "15:4").split(":").map(Number);
  await api("/api/autopilot/start", { items: chosen.map((v) => ({ video: v, targetMinutes: tm, speedFactor: sf })) });
  toast(`Queued ${chosen.length} video(s) in Autopilot.`, null, null, 4000);
});
$("apStopBtn")?.addEventListener("click", () => void api("/api/autopilot/stop", {}));
$("apClearBtn")?.addEventListener("click", () => void api("/api/autopilot/clear", {}));

// ---- Inline Before / After Wipe Card in Right Panel ----
function renderInlineWipe() {
  const box = $("inlineWipe");
  if (!box) return;
  const imgs = (S.thumbs ?? []).slice(0, 2);
  if (imgs.length < 2) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  $("iwImgA").src = `/p/${encPath(imgs[1].path)}`;
  $("iwImgB").src = `/p/${encPath(imgs[0].path)}`;
}
$("iwSlider")?.addEventListener("input", (e) => {
  const v = Number(e.target.value);
  $("iwOver").style.clipPath = `inset(0 0 0 ${v}%)`;
  $("iwLine").style.left = `${v}%`;
});
$("iwRevertBtn")?.addEventListener("click", () => {
  if (S.history?.canUndo) void api("/api/edl/undo", {});
  else toast("Nothing to revert.", null, null, 3000);
});

// ---- Studio Sound Library Search & Real Style Hover Previews ----
function renderStudioSounds() {
  const el = $("studioSoundList");
  if (!el) return;
  const q = ($("soundSearchInput")?.value || "").trim().toLowerCase();
  const list = (S.sfxPresets ?? [])
    .filter((s) => !q || (s.name || s.label || s.id).toLowerCase().includes(q) || (s.category || "").toLowerCase().includes(q) || (s.tags || []).some((t) => t.toLowerCase().includes(q)))
    .slice(0, 40);
  el.innerHTML = list.length
    ? list
        .map(
          (s) => `<div class="audio-row">
            <span><b>${esc(s.name || s.label)}</b> <span class="meta">${esc(s.category || s.kind || "")}${s.seconds ? ` · ${s.seconds}s` : ""}</span></span>
            <div class="sv-actions">
              <button class="btn ghost sm" data-play-sfx="${esc(s.id)}">▶</button>
              <button class="btn ghost sm" data-add-sfx="${esc(s.id)}" data-lbl="${esc(s.name || s.label)}">+ Timeline</button>
            </div>
          </div>`,
        )
        .join("")
    : `<div class="empty-msg">No matching sounds found.</div>`;
  el.querySelectorAll("[data-play-sfx]").forEach((b) => b.addEventListener("click", () => playSfxPreset(b.dataset.playSfx)));
  el.querySelectorAll("[data-add-sfx]").forEach((b) =>
    b.addEventListener("click", async () => {
      if (S.source?.type !== "file") return toast("Open a video in Editor first.", null, null, 3000);
      playSfxPreset(b.dataset.addSfx);
      await api("/api/edl/sfx", { video: S.source.path, duration: S.dur, time: S.t, preset: b.dataset.addSfx, label: b.dataset.lbl });
      toast(`Placed ${b.dataset.lbl} at ${fmt(S.t)}`, null, null, 3000);
    }),
  );
}
$("soundSearchInput")?.addEventListener("input", renderStudioSounds);

document.querySelectorAll("#styleFilterTabs .mode-tab").forEach((b) =>
  b.addEventListener("click", () => {
    styleFilter = b.dataset.sf;
    document.querySelectorAll("#styleFilterTabs .mode-tab").forEach((x) => x.classList.toggle("active", x === b));
    renderKits();
  }),
);
$("styleSearchInput")?.addEventListener("input", renderKits);
$("closeSampleBtn")?.addEventListener("click", () => {
  $("sampleVideo").pause();
  $("sampleVideo").src = "";
  $("sampleModal").hidden = true;
});

renderTransport();
await load();
connect();
setInterval(() => {
  const s = status();
  const clk = document.querySelector("#nowCard .clock");
  if (clk && s.clock) clk.textContent = s.clock;
  const pillSpan = document.querySelector("#statusPill span:last-child");
  if (s.tone === "work" && s.clock && pillSpan && pillSpan !== document.querySelector("#statusPill .dot")) pillSpan.textContent = s.clock;
  document.querySelectorAll(".steps li.open").forEach((li) => {
    const d = li.querySelector(".dur");
    if (d && li.dataset.ts) d.textContent = since(Date.now() - Number(li.dataset.ts));
  });
}, 1000);
