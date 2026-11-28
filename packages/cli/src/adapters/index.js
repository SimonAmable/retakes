import fs from "node:fs";
import path from "node:path";
import { fail } from "../util.js";
import { VIDEO_EXT } from "../media.js";
import hyperframes from "./hyperframes.js";
import remotion from "./remotion.js";
import generic from "./generic.js";

// An adapter teaches Retakes one video engine. Everything is optional except id/label/detect.
//   detect(root)            → score 0..100 (highest wins)
//   ignore                  → extra ignore patterns (caches, render output folders)
//   renderDirs              → where finished renders land
//   renderHint              → the command that makes a render, shown to people and agents
//   timeline(readFile)      → [{ id, file, start, duration }] scenes, sent with each version
//   locate(timeline, t)     → where a timestamp lives in the source (scene file + local time)
export const ADAPTERS = [hyperframes, remotion, generic];

export function getAdapter(id) {
  const a = ADAPTERS.find((x) => x.id === id);
  if (!a) fail(`Unknown engine "${id}". Known: ${ADAPTERS.map((x) => x.id).join(", ")}`);
  return a;
}

export function detectAdapter(root) {
  let best = generic;
  let score = 0;
  for (const a of ADAPTERS) {
    const s = a.detect(root);
    if (s > score) {
      best = a;
      score = s;
    }
  }
  return best;
}

function newestVideo(dir, depth, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (depth > 0 && e.name !== "node_modules" && !e.name.startsWith(".")) newestVideo(p, depth - 1, out);
    } else if (e.isFile() && VIDEO_EXT.includes(path.extname(e.name).toLowerCase())) {
      const st = fs.statSync(p);
      if (!out.best || st.mtimeMs > out.best.mtimeMs) out.best = { path: p, mtimeMs: st.mtimeMs, size: st.size };
    }
  }
}

// The newest video file in the engine's render folders (or the project root as a last resort).
export function findRender(root, adapter) {
  const out = {};
  for (const d of adapter.renderDirs ?? []) newestVideo(path.join(root, d), 3, out);
  if (!out.best) newestVideo(root, 0, out);
  return out.best ?? null;
}
