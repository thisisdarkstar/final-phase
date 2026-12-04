// Local Style Bundles / Kits: open HyperFrames starter templates + custom user kit import/export.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { NOTES_DIR } from "./notes.mjs";

const KITS_DIR = "kits";

export const BUILTIN_KITS = [
  {
    id: "gaming-meme-pack",
    name: "Gaming Meme Pack",
    badge: "KIT · GAMING",
    desc: "Bold Impact captions, 4× speed badge, shake/zoom hooks, and funny SFX cues.",
    grad: "linear-gradient(135deg,#ff5a36,#b8295a)",
    promptRules: "Use high-energy gaming pacing, bold yellow/white Impact captions with black stroke, 4x speedups on travel, and funny SFX/zoom gags on fails.",
    htmlTemplate: `<!doctype html><html><head><meta charset="utf-8"/><style>body{margin:0;background:#08080a;color:#fff;font-family:Impact,sans-serif;display:grid;place-items:center;height:100vh}.title{font-size:84px;color:#ffe600;text-shadow:0 6px 0 #000;letter-spacing:2px}</style></head><body><div data-composition-id="main" data-width="1920" data-height="1080" data-duration="5" data-fps="60"><div class="title">EPISODE 1</div></div></body></html>`,
  },
  {
    id: "kinetic-captions",
    name: "Kinetic Captions",
    badge: "KIT · CAPTIONS",
    desc: "Clean word-by-word pop-in subtitles for commentary, shorts, and reactions.",
    grad: "linear-gradient(135deg,#2563eb,#7c3aed)",
    promptRules: "Generate crisp kinetic captions centered in the lower third with pop-in scale animation and highlighted keywords.",
    htmlTemplate: `<!doctype html><html><head><meta charset="utf-8"/><style>body{margin:0;background:#0b0b0e;color:#fff;font-family:system-ui,sans-serif;display:grid;place-items:center;height:100vh}.cap{font-size:64px;font-weight:800;background:rgba(0,0,0,0.75);padding:16px 32px;border-radius:16px}</style></head><body><div data-composition-id="main" data-width="1920" data-height="1080" data-duration="5" data-fps="60"><div class="cap">Kinetic <span style="color:#4ade80">Captions</span></div></div></body></html>`,
  },
  {
    id: "neon-arcade",
    name: "Neon Arcade Intro",
    badge: "KIT · INTRO",
    desc: "Retro synthwave grid + glowing episode title card for gaming series.",
    grad: "linear-gradient(135deg,#db2777,#4f46e5)",
    promptRules: "Style cards with neon magenta/cyan glow, dark grid backdrop, and synth riser/whoosh transitions.",
    htmlTemplate: `<!doctype html><html><head><meta charset="utf-8"/><style>body{margin:0;background:#090414;color:#fff;font-family:system-ui,sans-serif;display:grid;place-items:center;height:100vh}.neon{font-size:76px;font-weight:900;color:#22d3ee;text-shadow:0 0 24px #22d3ee,0 0 48px #ec4899}</style></head><body><div data-composition-id="main" data-width="1920" data-height="1080" data-duration="4" data-fps="60"><div class="neon">PART 1</div></div></body></html>`,
  },
  {
    id: "docu-card",
    name: "Documentary Paper Card",
    badge: "KIT · STORY",
    desc: "Warm paper/editorial typography for explainers, essays, and deep dives.",
    grad: "linear-gradient(135deg,#d97706,#78350f)",
    promptRules: "Use editorial serif headings on warm off-white paper cards with subtle highlighter accents and paper/knock SFX.",
    htmlTemplate: `<!doctype html><html><head><meta charset="utf-8"/><style>body{margin:0;background:#f4efe6;color:#1c1917;font-family:Georgia,serif;display:grid;place-items:center;height:100vh}.card{font-size:64px;border-bottom:4px solid #dc2626;padding-bottom:12px}</style></head><body><div data-composition-id="main" data-width="1920" data-height="1080" data-duration="5" data-fps="60"><div class="card">Chapter One</div></div></body></html>`,
  },
];

export async function listKits(root) {
  const custom = [];
  const dir = path.join(root, NOTES_DIR, KITS_DIR);
  try {
    const files = await readdir(dir);
    for (const f of files) {
      if (!f.endsWith(".json")) continue;
      try {
        custom.push({ ...JSON.parse(await readFile(path.join(dir, f), "utf8")), custom: true });
      } catch {}
    }
  } catch {}
  return [...BUILTIN_KITS, ...custom];
}

export async function saveCustomKit(root, kit) {
  const dir = path.join(root, NOTES_DIR, KITS_DIR);
  await mkdir(dir, { recursive: true });
  const id = String(kit.id || `kit_${Date.now().toString(36)}`).replace(/[^a-zA-Z0-9_-]/g, "_");
  const full = {
    id,
    name: String(kit.name || "Custom Style Kit").slice(0, 60),
    badge: String(kit.badge || "CUSTOM KIT").slice(0, 24),
    desc: String(kit.desc || "User-saved style bundle").slice(0, 200),
    grad: kit.grad || "linear-gradient(135deg,#0ea5e9,#6366f1)",
    promptRules: String(kit.promptRules || "").slice(0, 2000),
    htmlTemplate: String(kit.htmlTemplate || "").slice(0, 20000),
    custom: true,
    updatedAt: Date.now(),
  };
  await writeFile(path.join(dir, `${id}.json`), JSON.stringify(full, null, 2));
  return full;
}

export async function applyKitToProject(root, kitId) {
  const kits = await listKits(root);
  const kit = kits.find((k) => k.id === kitId);
  if (!kit) throw new Error("Kit not found.");
  const dest = path.join(root, "index.html");
  const prev = await readFile(dest, "utf8").catch(() => null);
  if (prev != null) {
    const bdir = path.join(root, NOTES_DIR, "backups");
    await mkdir(bdir, { recursive: true });
    await writeFile(path.join(bdir, `index_${Date.now().toString(36)}.html`), prev, "utf8").catch(() => {});
  }
  await writeFile(dest, kit.htmlTemplate || BUILTIN_KITS[0].htmlTemplate, "utf8");
  return { kit, file: "index.html" };
}

import { existsSync, readdirSync, readFileSync } from "node:fs";

const EXT_KITS_DIR = process.env.FP_KITS_DIR || "D:\\git-tools\\final-phase\\app\\resources\\kits";
const EXT_STYLE_INDEX = process.env.FP_STYLE_INDEX || "D:\\git-tools\\final-phase\\extracted-assets\\manifests\\style-index.json";
const EXT_LOOKS_FILE = process.env.FP_LOOKS_FILE || "D:\\git-tools\\final-phase\\extracted-assets\\manifests\\living-looks.json";
export const EXT_PREVIEWS_DIR = process.env.FP_PREVIEWS_DIR || "D:\\git-tools\\final-phase\\asar\\out\\renderer\\previews";

export function loadExternalCatalog() {
  const styles = [];
  const seen = new Set();
  if (existsSync(EXT_KITS_DIR)) {
    try {
      for (const dir of readdirSync(EXT_KITS_DIR, { withFileTypes: true })) {
        if (!dir.isDirectory()) continue;
        const kf = path.join(EXT_KITS_DIR, dir.name, "kit.json");
        if (!existsSync(kf)) continue;
        const k = JSON.parse(readFileSync(kf, "utf8"));
        const id = k.id || dir.name;
        seen.add(id);
        const hasStill = existsSync(path.join(EXT_PREVIEWS_DIR, `${id}.jpg`));
        const hasLoop = existsSync(path.join(EXT_PREVIEWS_DIR, `${id}.mp4`));
        const hasSample = existsSync(path.join(EXT_PREVIEWS_DIR, `sample-${id}.mp4`));
        styles.push({
          id,
          category: "kit",
          name: k.name || id,
          badge: `${String(k.lane || "kit").toUpperCase()} · ${(k.formats || []).join("/") || "video"}`,
          desc: k.blurb || "",
          stillUrl: hasStill ? `/ext-preview/${id}.jpg` : null,
          loopUrl: hasLoop ? `/ext-preview/${id}.mp4` : null,
          sampleUrl: hasSample ? `/ext-preview/sample-${id}.mp4` : null,
          promptRules: `Use the "${k.name || id}" style (${k.blurb || ""}). Build a HyperFrames index.html composition matching this aesthetic.`,
          externalKit: true,
        });
      }
    } catch {}
  }
  if (existsSync(EXT_STYLE_INDEX)) {
    try {
      const idx = JSON.parse(readFileSync(EXT_STYLE_INDEX, "utf8"));
      for (const s of idx) {
        if (!s?.id || seen.has(s.id)) continue;
        const hasStill = existsSync(path.join(EXT_PREVIEWS_DIR, `${s.id}.jpg`));
        const hasLoop = existsSync(path.join(EXT_PREVIEWS_DIR, `${s.id}.mp4`));
        const hasSample = existsSync(path.join(EXT_PREVIEWS_DIR, `sample-${s.id}.mp4`));
        if (!hasStill && !hasLoop) continue;
        seen.add(s.id);
        styles.push({
          id: s.id,
          category: "faceless",
          name: s.name || s.id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
          badge: s.formats || s.loopShape || "STYLE",
          desc: s.voice ? `Voice: ${s.voice} · ${s.loopShape || "16:9"}` : `${s.loopShape || "16:9"} faceless style`,
          stillUrl: hasStill ? `/ext-preview/${s.id}.jpg` : null,
          loopUrl: hasLoop ? `/ext-preview/${s.id}.mp4` : null,
          sampleUrl: hasSample ? `/ext-preview/sample-${s.id}.mp4` : null,
          promptRules: `Create a HyperFrames video in the "${s.name || s.id}" visual style (${s.loopShape || "16:9"}).`,
          externalStyle: true,
        });
      }
    } catch {}
  }
  if (existsSync(EXT_LOOKS_FILE)) {
    try {
      const looks = JSON.parse(readFileSync(EXT_LOOKS_FILE, "utf8"));
      for (const lk of looks) {
        if (!lk?.id) continue;
        const hasStill = existsSync(path.join(EXT_PREVIEWS_DIR, "looks", `${lk.id}.jpg`));
        const hasSheet = existsSync(path.join(EXT_PREVIEWS_DIR, "looks", `${lk.id}-sheet.jpg`));
        styles.push({
          id: `look-${lk.id}`,
          category: "look",
          name: lk.look || lk.id,
          badge: `LOOK · ${lk.bestFor || "Editorial"}`,
          desc: lk.blurb || "",
          stillUrl: hasStill ? `/ext-preview/looks/${lk.id}.jpg` : null,
          sheetUrl: hasSheet ? `/ext-preview/looks/${lk.id}-sheet.jpg` : null,
          loopUrl: null,
          sampleUrl: null,
          promptRules: `Design in the "${lk.look}" Living Look (${lk.blurb}). Best for: ${lk.bestFor}.`,
        });
      }
    } catch {}
  }
  return styles;
}
