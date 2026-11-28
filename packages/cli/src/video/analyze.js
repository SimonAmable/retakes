import { COL_FPS, COL_H, COL_W, corr, frame, hist, histDist, mad, meanLuma } from "./frames.js";

const median = (arr) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[s.length >> 1];
};
const round = (x, p = 3) => Math.round(x * 10 ** p) / 10 ** p;

// Frame-to-frame change: how much the picture moves, 0..255 per frame.
export function motionCurve(fr) {
  const d = new Float32Array(fr.count);
  for (let i = 1; i < fr.count; i++) d[i] = mad(frame(fr, i - 1), frame(fr, i));
  return d;
}

// Scene boundaries: hard cuts (one-frame jumps) and gradual transitions (dissolves, wipes,
// fades, animated handoffs) found as prominent changes over ~0.3 s that no hard cut explains.
export function detectCuts(fr, d) {
  const n = fr.count;
  const fps = fr.fps;
  const W = Math.max(3, Math.round(fps / 2));
  const hists = Array.from({ length: n }, (_, i) => hist(frame(fr, i)));
  const cuts = [];

  for (let i = 1; i < n; i++) {
    const around = [];
    for (let k = Math.max(1, i - W); k <= Math.min(n - 1, i + W); k++) if (Math.abs(k - i) > 1) around.push(d[k]);
    const local = median(around);
    const hd = histDist(hists[i - 1], hists[i]);
    const layout = corr(frame(fr, i - 1), frame(fr, i));
    const jump = d[i] > 10 && d[i] > 4 * local + 5;
    if ((jump && (hd > 0.1 || layout < 0.6)) || (hd > 0.45 && d[i] > 18)) cuts.push({ frame: i, kind: "cut", strength: d[i], frames: 1 });
  }

  const k = Math.max(3, Math.round(fps * 0.3));
  const G = new Float32Array(n);
  for (let i = k; i < n; i++) G[i] = mad(frame(fr, i - k), frame(fr, i));
  for (let i = k; i < n; i++) {
    if (G[i] < 22) continue;
    let isPeak = true;
    for (let j = Math.max(k, i - k); j <= Math.min(n - 1, i + k); j++) if (G[j] > G[i]) isPeak = false;
    if (!isPeak) continue;
    const win = [];
    for (let j = Math.max(k, i - Math.round(fps)); j <= Math.min(n - 1, i + Math.round(fps)); j++) win.push(G[j]);
    if (G[i] < 1.5 * median(win)) continue;
    if (corr(frame(fr, i - k), frame(fr, i)) > 0.45 && histDist(hists[i - k], hists[i]) < 0.25) continue;
    if (cuts.some((c) => Math.abs(c.frame - (i - (k >> 1))) <= k)) continue;
    // Extent: where frame-to-frame change stays raised around the peak.
    const base = median(win.map((_, idx) => d[Math.max(1, Math.min(n - 1, i - Math.round(fps) + idx))])) * 1.5 + 0.8;
    let a = i - k;
    let b = i;
    while (a > 1 && d[a] > base) a--;
    while (b < n - 1 && d[b + 1] > base) b++;
    cuts.push({ frame: Math.round((a + b) / 2), kind: "transition", strength: G[i], frames: Math.max(2, b - a), from: a, to: b });
  }

  cuts.sort((x, y) => x.frame - y.frame);
  const minGap = Math.round(fps * 0.25);
  const out = [];
  for (const c of cuts) {
    const last = out[out.length - 1];
    if (last && c.frame - last.frame < minGap) {
      if (c.strength > last.strength) out[out.length - 1] = c;
    } else out.push(c);
  }
  return out.filter((c) => c.frame > minGap && c.frame < n - minGap);
}

function classify(fr, c) {
  if (c.kind === "cut") return "cut";
  let lo = 255;
  let hi = 0;
  for (let j = c.from; j <= c.to; j++) {
    const l = meanLuma(frame(fr, j));
    lo = Math.min(lo, l);
    hi = Math.max(hi, l);
  }
  if (lo < 14) return `fade through black (${c.frames}f)`;
  if (hi > 242) return `fade through white (${c.frames}f)`;
  return `transition (${c.frames}f)`;
}

function motionLabel(m) {
  if (m < 0.4) return "still";
  if (m < 1.5) return "low";
  if (m < 4.5) return "medium";
  return "high";
}

export function palette(fr, t0, t1, max = 5) {
  const px = COL_W * COL_H;
  const a = Math.max(0, Math.floor(t0 * COL_FPS));
  const b = Math.min(fr.colorCount, Math.max(a + 1, Math.ceil(t1 * COL_FPS)));
  const bins = new Map();
  let total = 0;
  for (let f = a; f < b; f++) {
    const base = f * px * 3;
    for (let p = 0; p < px; p++) {
      const r = fr.color[base + p * 3];
      const g = fr.color[base + p * 3 + 1];
      const bl = fr.color[base + p * 3 + 2];
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (bl >> 4);
      const e = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      e.n++;
      e.r += r;
      e.g += g;
      e.b += bl;
      bins.set(key, e);
      total++;
    }
  }
  const sorted = [...bins.values()].sort((x, y) => y.n - x.n).map((e) => ({ r: e.r / e.n, g: e.g / e.n, b: e.b / e.n, n: e.n }));
  const picked = [];
  for (const c of sorted) {
    const near = picked.find((p) => Math.hypot(p.r - c.r, p.g - c.g, p.b - c.b) < 48);
    if (near) near.n += c.n;
    else picked.push({ ...c });
    if (picked.length >= max * 3) break;
  }
  const hex = (v) => Math.round(v).toString(16).padStart(2, "0");
  return picked
    .sort((x, y) => y.n - x.n)
    .slice(0, max)
    .map((p) => ({ hex: `#${hex(p.r)}${hex(p.g)}${hex(p.b)}`, share: round(p.n / Math.max(1, total), 2) }));
}

// Resample a curve to n points (motion profiles of scenes with different lengths).
export function resample(arr, n) {
  const out = new Float32Array(n);
  if (!arr.length) return out;
  for (let i = 0; i < n; i++) {
    const x = (i / Math.max(1, n - 1)) * (arr.length - 1);
    const i0 = Math.floor(x);
    const i1 = Math.min(arr.length - 1, i0 + 1);
    out[i] = arr[i0] + (arr[i1] - arr[i0]) * (x - i0);
  }
  return out;
}

export function scenesOf(fr, d, duration) {
  const cuts = detectCuts(fr, d);
  const fps = fr.fps;
  const bounds = [0, ...cuts.map((c) => c.frame), fr.count];
  const scenes = [];
  for (let s = 0; s < bounds.length - 1; s++) {
    const f0 = bounds[s];
    const f1 = bounds[s + 1];
    const t0 = f0 / fps;
    const t1 = s === bounds.length - 2 ? Math.max(f1 / fps, duration || 0) : f1 / fps;
    const inner = [];
    for (let i = f0 + 2; i < f1 - 1; i++) inner.push(d[i]);
    const m = inner.length ? inner.reduce((x, y) => x + y, 0) / inner.length : 0;
    let lum = 0;
    for (let i = f0; i < f1; i += Math.max(1, Math.round(fps / 4))) lum += meanLuma(frame(fr, i));
    lum /= Math.max(1, Math.ceil((f1 - f0) / Math.max(1, Math.round(fps / 4))));
    scenes.push({
      index: s + 1,
      start: round(t0),
      end: round(t1),
      duration: round(t1 - t0),
      startFrame: f0,
      endFrame: f1,
      in: s === 0 ? "start" : classify(fr, cuts[s - 1]),
      motion: round(m, 2),
      motionLabel: motionLabel(m),
      luma: Math.round(lum),
      palette: palette(fr, t0, t1),
      profile: [...resample(inner, 24)].map((x) => round(x, 2)),
    });
  }
  return { cuts, scenes };
}

// The busiest moments that aren't cuts: where to look frame by frame for easing and timing.
export function motionPeaks(fr, d, cuts, max = 6) {
  const fps = fr.fps;
  const med = median([...d].filter((x) => x > 0)) || 0.5;
  const peaks = [];
  const W = Math.round(fps * 0.4);
  for (let i = 2; i < fr.count - 2; i++) {
    if (d[i] < Math.max(3, med * 3)) continue;
    let top = true;
    for (let j = Math.max(1, i - W); j <= Math.min(fr.count - 1, i + W); j++) if (d[j] > d[i]) top = false;
    if (!top || cuts.some((c) => Math.abs(c.frame - i) < W)) continue;
    peaks.push({ frame: i, t: round(i / fps), strength: round(d[i], 2) });
  }
  return peaks.sort((a, b) => b.strength - a.strength).slice(0, max).sort((a, b) => a.frame - b.frame);
}

// Long still stretches (title holds, end cards): pacing information.
export function holds(fr, d, minSec = 0.6) {
  const out = [];
  let a = -1;
  for (let i = 1; i <= fr.count; i++) {
    const still = i < fr.count && d[i] < 0.25;
    if (still && a < 0) a = i - 1;
    if (!still && a >= 0) {
      if ((i - a) / fr.fps >= minSec) out.push({ start: round(a / fr.fps), end: round(i / fr.fps) });
      a = -1;
    }
  }
  return out;
}
