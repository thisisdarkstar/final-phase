// Local Audio Studio: mic recordings, custom music/SFX uploads, and Windows SAPI offline TTS.
import { execFile } from "node:child_process";
import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { NOTES_DIR } from "./notes.mjs";

const AUDIO_DIR = "audio";

export async function audioDir(root) {
  const dir = path.join(root, NOTES_DIR, AUDIO_DIR);
  await mkdir(dir, { recursive: true });
  return dir;
}

export async function listAudio(root) {
  const dir = path.join(root, NOTES_DIR, AUDIO_DIR);
  try {
    const files = await readdir(dir);
    const out = [];
    for (const f of files) {
      if (!/\.(wav|mp3|ogg|webm|m4a)$/i.test(f)) continue;
      const s = await stat(path.join(dir, f)).catch(() => null);
      if (s?.isFile()) out.push({ name: f, path: `${NOTES_DIR}/${AUDIO_DIR}/${f}`, size: s.size, mtime: s.mtimeMs });
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  } catch {
    return [];
  }
}

export async function saveAudioFile(root, filename, dataUrl) {
  const m = /^data:([^;]+);base64,(.+)$/.exec(String(dataUrl ?? ""));
  if (!m) return null;
  const extMatch = /\.(wav|mp3|ogg|webm|m4a)$/i.exec(String(filename ?? ""));
  const ext = extMatch ? extMatch[1].toLowerCase() : m[1].includes("webm") ? "webm" : m[1].includes("mp3") || m[1].includes("mpeg") ? "mp3" : "wav";
  const base = String(filename || "audio").replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32);
  const name = `${base}_${Date.now().toString(36)}.${ext}`;
  const dir = await audioDir(root);
  await writeFile(path.join(dir, name), Buffer.from(m[2], "base64"));
  return { name, path: `${NOTES_DIR}/${AUDIO_DIR}/${name}` };
}

export async function generateLocalTts(root, text, rate = 0) {
  if (process.platform !== "win32") throw new Error("Built-in local TTS currently requires Windows System.Speech.");
  const clean = String(text ?? "").trim().slice(0, 2000);
  if (!clean) throw new Error("Enter text for voiceover.");
  const dir = await audioDir(root);
  const name = `tts_${Date.now().toString(36)}.wav`;
  const dest = path.join(dir, name);
  const b64 = Buffer.from(clean, "utf8").toString("base64");
  const r = Math.max(-5, Math.min(5, Math.round(Number(rate) || 0)));
  const ps = [
    "Add-Type -AssemblyName System.Speech;",
    "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;",
    `$s.Rate = ${r};`,
    `$s.SetOutputToWaveFile('${dest.replace(/'/g, "''")}');`,
    `$txt = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64}'));`,
    "$s.Speak($txt);",
    "$s.Dispose();",
  ].join(" ");
  await new Promise((resolve, reject) => {
    execFile("powershell", ["-NoProfile", "-Command", ps], { timeout: 30000, windowsHide: true }, (err) => {
      if (err) reject(new Error(`Local TTS failed: ${err.message}`));
      else resolve();
    });
  });
  return { name, path: `${NOTES_DIR}/${AUDIO_DIR}/${name}` };
}
