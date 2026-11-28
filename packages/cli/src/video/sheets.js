import fs from "node:fs";
import path from "node:path";
import { drawtext, ensureDir, esc, ffRun, ffWrite, rmDir } from "./ff.js";

// Pull exact frames at the given times in ONE decode pass, scaled to `width`, each stamped
// with its timestamp. Returns the file paths in time order.
export function extractFrames(video, times, dir, { width = 320, fps = 30, duration, stamp = true } = {}) {
  ensureDir(dir);
  for (const f of fs.readdirSync(dir)) if (/^f\d+\.jpg$/.test(f)) fs.rmSync(path.join(dir, f));
  if (!times.length) return [];
  const half = 0.5 / fps;
  const last = duration ? duration - 1 / fps : Infinity;
  const ts = [...new Set(times.map((t) => Math.round(Math.max(0, Math.min(last, t)) * fps)))].sort((a, b) => a - b).map((n) => n / fps);
  const expr = ts.map((t) => `between(t\\,${(t - half).toFixed(4)}\\,${(t + half - 0.0001).toFixed(4)})`).join("+");
  const filters = [`select='${expr}'`, `scale=${width}:-2:flags=bicubic`];
  const label = stamp && drawtext("%{pts\\:hms}", { size: Math.max(12, Math.round(width / 18)) });
  if (label) filters.push(label);
  // Long filter expressions go through a script file (Windows command lines are short).
  const script = path.join(dir, "select.txt");
  fs.writeFileSync(script, filters.join(","));
  ffRun(["-i", video, "-an", "-filter_script:v", script, "-fps_mode", "passthrough", "-q:v", "3", path.join(dir, "f%04d.jpg")]);
  fs.rmSync(script, { force: true });
  return fs.readdirSync(dir).filter((f) => /^f\d+\.jpg$/.test(f)).sort().map((f) => path.join(dir, f));
}

// Many sheets from ONE decode pass: gather every requested frame once, then tile each group.
//   groups: [{ times, cols, width, out }]
export function sheetsBatch(video, groups, { fps, duration, tmp }) {
  const toFrame = (t) => Math.round(Math.max(0, Math.min(duration ? duration - 1 / fps : Infinity, t)) * fps);
  const all = [...new Set(groups.flatMap((g) => g.times.map(toFrame)))].sort((a, b) => a - b);
  const dir = path.join(tmp, "batch");
  const files = extractFrames(video, all.map((n) => n / fps), dir, { width: Math.max(...groups.map((g) => g.width)), fps, duration });
  if (files.length !== all.length) {
    // Variable-frame-rate sources can make the single pass miss a frame: fall back to one pass per sheet.
    rmDir(dir);
    return groups.map((g) => sheet(video, g.times, g.out, { cols: g.cols, width: g.width, fps, duration, tmp }));
  }
  const byFrame = new Map(all.map((n, i) => [n, files[i]]));
  const made = [];
  for (const g of groups) {
    const fs_ = [...new Set(g.times.map(toFrame))].map((n) => byFrame.get(n)).filter(Boolean);
    made.push(tile(fs_, Math.min(g.cols, fs_.length), g.out, g.width));
  }
  rmDir(dir);
  return made;
}

// Lay images out in a grid (all the same size).
export function tile(files, cols, out, width) {
  if (!files.length) return null;
  ensureDir(path.dirname(out));
  const rows = Math.ceil(files.length / cols);
  const list = path.join(path.dirname(out), `.${path.basename(out)}.txt`);
  const lines = ["ffconcat version 1.0"];
  for (const f of files) lines.push(`file '${f.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`, "duration 0.04");
  lines.push(`file '${files[files.length - 1].replace(/\\/g, "/").replace(/'/g, "'\\''")}'`);
  fs.writeFileSync(list, lines.join("\n"));
  ffRun(["-f", "concat", "-safe", "0", "-i", list, "-frames:v", "1", "-vf", `${width ? `scale=${width}:-2,` : ""}tile=${cols}x${rows}:padding=4:margin=4:color=0x101114`, "-q:v", "3", out]);
  fs.rmSync(list, { force: true });
  return out;
}

// Grab frames, tile them, clean up.
export function sheet(video, times, out, { cols, width, fps, duration, tmp }) {
  const dir = path.join(tmp, path.basename(out, path.extname(out)));
  const files = extractFrames(video, times, dir, { width, fps, duration });
  const r = tile(files, Math.min(cols, files.length), out);
  rmDir(dir);
  return r;
}

// Two videos, same relative moments: top row reference, bottom row candidate.
export function pairSheet(refVideo, refTimes, candVideo, candTimes, out, { width = 360, fps = 30, refDuration, candDuration, tmp, labels }) {
  const a = extractFrames(refVideo, refTimes, path.join(tmp, "pa"), { width, fps, duration: refDuration });
  const b = extractFrames(candVideo, candTimes, path.join(tmp, "pb"), { width, fps, duration: candDuration });
  if (!a.length || !b.length) return null;
  const n = Math.min(a.length, b.length);
  // Both rows need the same cell size: pad the candidate frames to the reference size.
  const sized = path.join(tmp, "pc");
  ensureDir(sized);
  const files = [];
  for (let i = 0; i < n; i++) {
    const o1 = path.join(sized, `r${i}.jpg`);
    const o2 = path.join(sized, `c${i}.jpg`);
    const lab = (t) => drawtext(esc(t), { size: 15, x: "8", y: "h-th-10" });
    const fit = `scale=${width}:${Math.round((width * 9) / 16)}:force_original_aspect_ratio=decrease,pad=${width}:${Math.round((width * 9) / 16)}:(ow-iw)/2:(oh-ih)/2:color=0x101114`;
    ffRun(["-i", a[i], "-vf", [fit, i === 0 && labels ? lab(labels[0]) : null].filter(Boolean).join(","), "-q:v", "3", o1]);
    ffRun(["-i", b[i], "-vf", [fit, i === 0 && labels ? lab(labels[1]) : null].filter(Boolean).join(","), "-q:v", "3", o2]);
    files.push(o1);
  }
  for (let i = 0; i < n; i++) files.push(path.join(sized, `c${i}.jpg`));
  const r = tile(files, n, out);
  rmDir(path.join(tmp, "pa"));
  rmDir(path.join(tmp, "pb"));
  rmDir(sized);
  return r;
}

// ── Timeline image: motion, audio energy, beats, hits, cuts on one strip ─────
export async function timelineImage(out, { duration, motion, fps, cuts, scenes, audio }) {
  const W = 1600;
  const H = 300;
  const px = Buffer.alloc(W * H * 3);
  const set = (x, y, [r, g, b], a = 1) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 3;
    px[i] = px[i] * (1 - a) + r * a;
    px[i + 1] = px[i + 1] * (1 - a) + g * a;
    px[i + 2] = px[i + 2] * (1 - a) + b * a;
  };
  const rect = (x0, y0, x1, y1, c, a = 1) => {
    for (let y = Math.max(0, y0 | 0); y < Math.min(H, y1); y++) for (let x = Math.max(0, x0 | 0); x < Math.min(W, x1); x++) set(x, y, c, a);
  };
  const L = 40;
  const R = W - 12;
  const X = (t) => Math.round(L + (t / duration) * (R - L));
  rect(0, 0, W, H, [16, 17, 20]);
  // Scene bands, alternating shade.
  scenes.forEach((s, i) => rect(X(s.start), 26, X(s.end), 268, i % 2 ? [24, 26, 30] : [20, 22, 25]));
  // Motion (top band 30..130).
  const sorted = [...motion].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.97)] || 1;
  for (let x = L; x < R; x++) {
    const t = ((x - L) / (R - L)) * duration;
    const i = Math.min(motion.length - 1, Math.round(t * fps));
    const v = Math.min(1, motion[i] / p95);
    rect(x, 130 - v * 100, x + 1, 130, [214, 255, 61], 0.9);
  }
  // Audio energy (middle band 145..225), -60..0 dB.
  if (audio?.envelope?.length) {
    for (let x = L; x < R; x++) {
      const t = ((x - L) / (R - L)) * duration;
      const v = audio.envelope[Math.min(audio.envelope.length - 1, Math.round(t * audio.envelopeHz))];
      const h = Math.max(0, Math.min(1, (v + 60) / 60)) * 80;
      rect(x, 225 - h, x + 1, 225, [92, 170, 255], 0.85);
    }
    for (const b of audio.beats) rect(X(b), 232, X(b) + 1, 244, [180, 180, 190]);
    for (const h of audio.hits) rect(X(h.t), 246, X(h.t) + 2, 246 + 20 * h.strength, [255, 120, 60]);
  }
  // Cuts (red) and transitions (amber span).
  for (const c of cuts) {
    if (c.kind === "transition") rect(X(c.from / fps), 26, X(c.to / fps) + 1, 268, [255, 181, 71], 0.28);
    rect(X(c.frame / fps), 26, X(c.frame / fps) + 2, 268, c.kind === "cut" ? [255, 59, 107] : [255, 181, 71]);
  }
  // Ruler.
  for (let t = 0; t <= duration; t += 1) rect(X(t), 270, X(t) + 1, t % 5 === 0 ? 282 : 276, [140, 145, 150]);
  const labels = [];
  const lab = (text, x, y, size = 13) => {
    const d = drawtext(esc(text), { size, x: String(x), y: String(y), box: false });
    if (d) labels.push(d);
  };
  for (let t = 0; t <= duration; t += 5) lab(`${t}s`, X(t) + 3, 283, 12);
  lab("motion", 4, 34, 11);
  lab("audio", 4, 150, 11);
  lab("beats", 4, 231, 10);
  scenes.forEach((s) => {
    if (X(s.end) - X(s.start) >= 18) lab(String(s.index), X(s.start) + 3, 8, 12);
  });
  await ffWrite(["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`, "-i", "-", ...(labels.length ? ["-vf", labels.join(",")] : []), "-frames:v", "1", out], px);
  return out;
}
