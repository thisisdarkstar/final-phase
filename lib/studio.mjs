// Local Script Engine & Research workspace stored in .final-phase-lite/{scripts,research}/.
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { NOTES_DIR } from "./notes.mjs";

const uid = (p) => `${p}${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;

export async function listDocs(root, kind) {
  const dir = path.join(root, NOTES_DIR, kind);
  try {
    const files = await readdir(dir);
    const docs = [];
    for (const f of files) {
      if (!f.endsWith(".json")) continue;
      try {
        docs.push(JSON.parse(await readFile(path.join(dir, f), "utf8")));
      } catch {}
    }
    return docs.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

export async function saveDoc(root, kind, doc) {
  const dir = path.join(root, NOTES_DIR, kind);
  await mkdir(dir, { recursive: true });
  const id = doc.id || uid(kind[0]);
  const full = { ...doc, id, updatedAt: Date.now() };
  await writeFile(path.join(dir, `${id}.json`), JSON.stringify(full, null, 2));
  return full;
}

export async function deleteDoc(root, kind, id) {
  const safe = String(id).replace(/[^a-zA-Z0-9_-]/g, "");
  await rm(path.join(root, NOTES_DIR, kind, `${safe}.json`), { force: true }).catch(() => {});
  return true;
}

export function buildScriptPrompt({ title, topic, style, targetMinutes, researchSummary }) {
  return [
    `[Final Phase Script Engine]`,
    `Write a high-retention YouTube script using the Packaging-First + De-Slop workflow:`,
    `- Working Title / Packaging: ${title || topic}`,
    `- Style / Tone: ${style || "Fast-paced, funny gaming / commentary"}`,
    `- Target Runtime: ~${targetMinutes || 12} minutes`,
    researchSummary ? `- Research Context:\n${researchSummary.slice(0, 1500)}` : "",
    ``,
    `Deliver cleanly in Markdown with:`,
    `1. **3 Packaging Options** (Title + Thumbnail Concept + 1-sentence Promise)`,
    `2. **0:00–0:30 Cold Open Hook** (no "hey guys welcome back", jump straight into stakes)`,
    `3. **Beat-by-Beat Script** with [VISUAL / MEME / SFX] cues`,
    `4. **De-Slop Pass**: tight, conversational, zero AI clichés.`,
  ].filter(Boolean).join("\n");
}

export function buildResearchPrompt({ topic, goal }) {
  return [
    `[Final Phase Research Brief]`,
    `Research the following topic using web search if available and produce a sourced creator brief:`,
    `- Topic: ${topic}`,
    `- Goal / Angle: ${goal || "High-CTR YouTube episode angles, hooks, and key facts"}`,
    ``,
    `Include:`,
    `1. **Top Angles & Hooks** (why viewers care right now)`,
    `2. **Key Facts / Timeline / Mechanics** (with source URLs where applicable)`,
    `3. **Title & Thumbnail Ideas** based on proven curiosity gaps.`,
  ].join("\n");
}
