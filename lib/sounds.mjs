// Unified Sound Library: 18 built-in synthesized SFX/music + optional external CC0 fp-sounds-1 pack.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PUBLIC_AUDIO_DIR = path.resolve(HERE, "..", "public", "assets", "audio");

const DEFAULT_PACK_DIRS = [
  process.env.FP_SOUNDS_DIR,
  "D:\\git-tools\\final-phase\\extracted-assets\\downloaded\\sounds\\fp-sounds-1",
].filter(Boolean);

export const BUNDLED_SOUNDS = [
  { id: "whoosh", name: "Whoosh", kind: "sfx", category: "transition", url: "/assets/audio/sfx/whoosh.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "whoosh.wav") },
  { id: "swish", name: "Swish", kind: "sfx", category: "transition", url: "/assets/audio/sfx/swish.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "swish.wav") },
  { id: "pop", name: "Pop", kind: "sfx", category: "ui", url: "/assets/audio/sfx/pop.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "pop.wav") },
  { id: "ding", name: "Ding", kind: "sfx", category: "ui", url: "/assets/audio/sfx/ding.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "ding.wav") },
  { id: "impact", name: "Impact", kind: "sfx", category: "hit", url: "/assets/audio/sfx/impact.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "impact.wav") },
  { id: "sub", name: "Sub Drop", kind: "sfx", category: "hit", url: "/assets/audio/sfx/sub.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "sub.wav") },
  { id: "glitch", name: "Glitch", kind: "sfx", category: "fx", url: "/assets/audio/sfx/glitch.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "glitch.wav") },
  { id: "riser", name: "Riser", kind: "sfx", category: "transition", url: "/assets/audio/sfx/riser.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "riser.wav") },
  { id: "coin", name: "Coin", kind: "sfx", category: "game", url: "/assets/audio/sfx/coin.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "coin.wav") },
  { id: "knock", name: "Knock", kind: "sfx", category: "hit", url: "/assets/audio/sfx/knock.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "knock.wav") },
  { id: "paper", name: "Paper", kind: "sfx", category: "foley", url: "/assets/audio/sfx/paper.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "paper.wav") },
  { id: "stamp", name: "Stamp", kind: "sfx", category: "hit", url: "/assets/audio/sfx/stamp.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "stamp.wav") },
  { id: "shutter", name: "Shutter", kind: "sfx", category: "foley", url: "/assets/audio/sfx/shutter.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "shutter.wav") },
  { id: "tick", name: "Tick", kind: "sfx", category: "ui", url: "/assets/audio/sfx/tick.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "tick.wav") },
  { id: "type", name: "Key Type", kind: "sfx", category: "foley", url: "/assets/audio/sfx/type.wav", localPath: path.join(PUBLIC_AUDIO_DIR, "sfx", "type.wav") },
  { id: "music-headline", name: "Headline (Loop)", kind: "music", category: "bed", url: "/assets/audio/music/headline.ogg", localPath: path.join(PUBLIC_AUDIO_DIR, "music", "headline.ogg") },
  { id: "music-ticker", name: "Ticker (Loop)", kind: "music", category: "bed", url: "/assets/audio/music/ticker.ogg", localPath: path.join(PUBLIC_AUDIO_DIR, "music", "ticker.ogg") },
  { id: "music-vault", name: "Vault (Loop)", kind: "music", category: "bed", url: "/assets/audio/music/vault.ogg", localPath: path.join(PUBLIC_AUDIO_DIR, "music", "vault.ogg") },
];

let packRoot = null;
let packSounds = null;

export function findPackRoot() {
  if (packRoot !== null) return packRoot;
  packRoot = DEFAULT_PACK_DIRS.find((d) => existsSync(path.join(d, "pack.json"))) || "";
  return packRoot;
}

export function loadSoundLibrary() {
  const bundled = BUNDLED_SOUNDS.filter((s) => existsSync(s.localPath)).map(({ localPath, ...rest }) => rest);
  if (packSounds === null) {
    packSounds = [];
    const dir = findPackRoot();
    if (dir) {
      try {
        const j = JSON.parse(readFileSync(path.join(dir, "pack.json"), "utf8"));
        for (const f of j.files ?? []) {
          if (!f?.id || !f?.file) continue;
          packSounds.push({
            id: `pack:${f.id}`,
            name: f.name || f.id,
            kind: f.kind || "sfx",
            category: f.category || "pack",
            tags: f.tags || [],
            seconds: f.seconds ?? null,
            url: `/ext-sound/${f.file.replace(/^\/+/, "")}`,
            relFile: f.file,
          });
        }
      } catch {}
    }
  }
  return [...bundled, ...packSounds];
}

export function resolveSoundFile(presetOrId) {
  const b = BUNDLED_SOUNDS.find((s) => s.id === presetOrId);
  if (b && existsSync(b.localPath)) return b.localPath;
  if (String(presetOrId).startsWith("pack:")) {
    loadSoundLibrary();
    const p = packSounds?.find((s) => s.id === presetOrId);
    const dir = findPackRoot();
    if (p && dir) {
      const full = path.resolve(dir, ...p.relFile.split("/"));
      if (full.startsWith(path.resolve(dir) + path.sep) && existsSync(full)) return full;
    }
  }
  return null;
}
