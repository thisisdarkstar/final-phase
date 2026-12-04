// Local Autopilot: batch-processes multiple videos (Analyze -> Auto-Edit -> Render MP4) sequentially with persistence & isolation.
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { analyzeVideo } from "./analyze.mjs";
import { autoGenerateEdl, writeJsonAtomic } from "./edl.mjs";
import { NOTES_DIR } from "./notes.mjs";
import { startRender } from "./render.mjs";
import { VIDEO_EXT } from "./project.mjs";

const QUEUE_FILE = "autopilot.json";

export async function scanWatchFolder(folderPath) {
  try {
    const entries = await readdir(folderPath, { withFileTypes: true });
    const out = [];
    for (const e of entries) {
      if (!e.isFile() || !VIDEO_EXT.test(e.name)) continue;
      if (/_Episode\.mp4$/i.test(e.name) || /^Episode_/i.test(e.name)) continue;
      const full = path.join(folderPath, e.name);
      const s = await stat(full).catch(() => null);
      if (s && s.size > 0) out.push({ name: e.name, path: full, size: s.size, mtime: s.mtimeMs });
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  } catch {
    return [];
  }
}

export function createAutopilot({ root, onState, onFinishedOne, canStart = () => true }) {
  const queue = [];
  const queueFile = path.join(root, NOTES_DIR, QUEUE_FILE);
  let running = false;
  let stopCurrent = null;
  let cancelled = false;

  const persist = () => void writeJsonAtomic(queueFile, queue.slice(-40)).catch(() => {});
  const state = () => ({ running, queue: queue.map((q) => ({ ...q })) });
  const emit = () => {
    persist();
    onState?.(state());
  };

  async function init() {
    try {
      const saved = JSON.parse(await readFile(queueFile, "utf8"));
      if (Array.isArray(saved)) {
        for (const it of saved) {
          if (it?.id && it?.video) {
            queue.push({ ...it, status: it.status === "running" ? "stopped" : it.status, stage: it.status === "running" ? "Stopped on restart" : it.stage });
          }
        }
      }
    } catch {}
  }

  async function processNext() {
    if (running || cancelled) return;
    const item = queue.find((q) => q.status === "queued");
    if (!item) return;
    if (!canStart()) {
      setTimeout(() => void processNext(), 2000).unref?.();
      return;
    }
    running = true;
    item.status = "running";
    item.stage = "Analyzing";
    item.pct = 5;
    emit();

    try {
      // Autopilot analyzes without overwriting the active editor's open EDL or analysis state unless saveToDisk is isolated
      const analysis = await analyzeVideo(
        root,
        item.video,
        (p) => {
          item.stage = `Analyzing (${p.stage})`;
          item.pct = Math.round((p.pct || 0) * 0.25);
          emit();
        },
        { saveToDisk: false },
      );
      if (cancelled) throw new Error("Stopped.");
      const edl = autoGenerateEdl(analysis, { targetMinutes: item.targetMinutes || 15, speedFactor: item.speedFactor || 4 });
      const outputDir = path.isAbsolute(item.video) ? path.dirname(item.video) : root;

      const job = startRender({
        root,
        edl,
        options: {
          outputName: item.outputName,
          outputDir,
          resolution: item.resolution || "source",
          speedBadge: true,
          normalizeAudio: !!item.normalizeAudio,
        },
        onProgress: (p) => {
          item.stage = p.stage;
          item.pct = 25 + Math.round((p.pct || 0) * 0.75);
          emit();
        },
      });
      stopCurrent = job.stop;
      const res = await job.done;
      stopCurrent = null;
      item.status = "done";
      item.stage = `Saved ${res.file}`;
      item.pct = 100;
      onFinishedOne?.(res.file);
    } catch (e) {
      stopCurrent = null;
      item.status = cancelled ? "stopped" : "failed";
      item.error = e.message;
      item.stage = item.status === "stopped" ? "Stopped" : "Failed";
    } finally {
      running = false;
      emit();
      if (!cancelled) void processNext();
    }
  }

  return {
    init,
    state,
    isRunning: () => running,
    enqueue(items) {
      cancelled = false;
      for (const it of items) {
        if (!it?.video) continue;
        const baseName = path.basename(it.video, path.extname(it.video));
        queue.push({
          id: `ap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          video: it.video,
          outputName: it.outputName || `${baseName}_Episode.mp4`,
          targetMinutes: Number(it.targetMinutes) || 15,
          speedFactor: Number(it.speedFactor) || 4,
          resolution: it.resolution || "source",
          normalizeAudio: !!it.normalizeAudio,
          status: "queued",
          stage: "Queued",
          pct: 0,
          error: null,
        });
      }
      emit();
      void processNext();
      return state();
    },
    stop() {
      cancelled = true;
      stopCurrent?.();
      for (const q of queue) if (q.status === "queued") q.status = "stopped";
      emit();
      return state();
    },
    clearDone() {
      for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i].status !== "running") queue.splice(i, 1);
      }
      emit();
      return state();
    },
  };
}
