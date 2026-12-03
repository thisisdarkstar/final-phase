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

const decodeHtml = (s) =>
  String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();

export function parseMyInstantsHtml(html, base = "https://www.myinstants.com") {
  const out = [];
  const seen = new Set();
  const re = /play\('([^']+\.(?:mp3|wav|ogg|m4a))'[\s\S]{0,400}?<a\s+href="([^"]+)"[^>]*class="instant-link[^"]*"[^>]*>([^<]+)<\/a>/gi;
  for (const m of String(html || "").matchAll(re)) {
    const rawPath = m[1];
    const url = rawPath.startsWith("http") ? rawPath : new URL(rawPath, base).href;
    if (seen.has(url)) continue;
    seen.add(url);
    const pageUrl = m[2].startsWith("http") ? m[2] : new URL(m[2], base).href;
    out.push({ title: decodeHtml(m[3]) || path.basename(rawPath), url, pageUrl });
    if (out.length >= 24) break;
  }
  return out;
}

export async function searchMyInstants(query = "") {
  const q = String(query ?? "").trim();
  const target = q
    ? `https://www.myinstants.com/en/search/?name=${encodeURIComponent(q)}`
    : "https://www.myinstants.com/en/index/in/";
  const res = await fetch(target, {
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) FinalPhaseStudio/1.0" },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`Myinstants returned HTTP ${res.status}`);
  const html = await res.text();
  return parseMyInstantsHtml(html);
}

export async function importAudioFromUrl(root, rawUrl, label = "") {
  let u;
  try {
    u = new URL(String(rawUrl ?? "").trim());
  } catch {
    throw new Error("Invalid audio URL.");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http/https audio URLs are supported.");
  const res = await fetch(u.href, {
    headers: { "User-Agent": "Mozilla/5.0 FinalPhaseStudio/1.0" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  const extFromUrl = /\.(mp3|wav|ogg|webm|m4a)(?:$|\?)/i.exec(u.pathname)?.[1]?.toLowerCase();
  const ext = extFromUrl || (ct.includes("wav") ? "wav" : ct.includes("ogg") ? "ogg" : ct.includes("webm") ? "webm" : ct.includes("mp4") || ct.includes("m4a") ? "m4a" : "mp3");
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error("Downloaded audio file is empty.");
  if (buf.length > 15 * 1024 * 1024) throw new Error("Audio file exceeds 15 MB limit.");
  const rawBase = String(label || path.basename(u.pathname, path.extname(u.pathname)) || "sound");
  const clean = rawBase.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/_+/g, "_").slice(0, 36) || "sound";
  const name = `${clean}_${Date.now().toString(36)}.${ext}`;
  const dir = await audioDir(root);
  await writeFile(path.join(dir, name), buf);
  return { name, path: `${NOTES_DIR}/${AUDIO_DIR}/${name}`, size: buf.length };
}
