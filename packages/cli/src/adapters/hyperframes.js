import fs from "node:fs";
import path from "node:path";
import { locateGeneric } from "./locate.js";

// HyperFrames: HTML compositions rendered frame by frame. index.html mounts one
// scene per sub-composition with data-composition-src, data-start and data-duration.
function attr(tag, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, "i").exec(tag);
  return m ? m[1] : null;
}

export function parseScenes(indexHtml) {
  if (!indexHtml) return [];
  const scenes = [];
  for (const m of indexHtml.matchAll(/<[a-z][^>]*\sdata-composition-src\s*=\s*"[^"]*"[^>]*>/gi)) {
    const tag = m[0];
    const start = Number(attr(tag, "data-start"));
    const duration = Number(attr(tag, "data-duration"));
    if (!Number.isFinite(start) || !Number.isFinite(duration)) continue;
    scenes.push({
      id: attr(tag, "data-composition-id") || attr(tag, "id") || attr(tag, "data-composition-src"),
      file: attr(tag, "data-composition-src"),
      start,
      duration,
    });
  }
  return scenes.sort((a, b) => a.start - b.start);
}

export default {
  id: "hyperframes",
  label: "HyperFrames",
  detect(root) {
    if (fs.existsSync(path.join(root, "hyperframes.json"))) return 100;
    try {
      const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
      if (/data-composition-id/.test(html)) return 80;
    } catch {
      /* not HyperFrames */
    }
    return 0;
  },
  ignore: [".hyperframes/", ".thumbnails/", ".waveform-cache/", "renders/", "snapshots/"],
  renderDirs: ["renders"],
  renderHint: "npx hyperframes render --output renders/<name>.mp4",
  timeline(readFile) {
    return parseScenes(readFile("index.html"));
  },
  locate: locateGeneric,
};
