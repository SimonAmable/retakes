import fs from "node:fs";
import path from "node:path";
import { ffRead } from "./ff.js";

// Tiny frames are the basis of every measurement: 64×36 grayscale at the analysis frame
// rate (cuts, motion, similarity) and 16×9 RGB at 4 fps (colour).
export const SIG_W = 64;
export const SIG_H = 36;
export const SIG_N = SIG_W * SIG_H;
export const COL_W = 16;
export const COL_H = 9;
export const COL_FPS = 4;

export function analysisFps(info) {
  const f = info.fps || 30;
  return f > 60 ? 30 : Math.round(f * 1000) / 1000;
}

async function cached(file, build) {
  if (file && fs.existsSync(file)) return fs.readFileSync(file);
  const buf = await build();
  if (file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, buf);
  }
  return buf;
}

export async function loadFrames(video, { fps, cacheDir, key }) {
  const gray = await cached(cacheDir && path.join(cacheDir, `${key}-g${fps}.bin`), () =>
    ffRead(["-i", video, "-an", "-vf", `fps=${fps},scale=${SIG_W}:${SIG_H}:flags=area,format=gray`, "-f", "rawvideo", "-"]),
  );
  const color = await cached(cacheDir && path.join(cacheDir, `${key}-c${COL_FPS}.bin`), () =>
    ffRead(["-i", video, "-an", "-vf", `fps=${COL_FPS},scale=${COL_W}:${COL_H}:flags=area,format=rgb24`, "-f", "rawvideo", "-"]),
  );
  return {
    fps,
    gray,
    count: Math.floor(gray.length / SIG_N),
    color,
    colorCount: Math.floor(color.length / (COL_W * COL_H * 3)),
  };
}

export const frame = (fr, i) => fr.gray.subarray(i * SIG_N, (i + 1) * SIG_N);

// Mean absolute difference between two frames, 0..255.
export function mad(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

export function hist(f, bins = 16) {
  const h = new Float32Array(bins);
  const k = 256 / bins;
  for (let i = 0; i < f.length; i++) h[(f[i] / k) | 0]++;
  for (let i = 0; i < bins; i++) h[i] /= f.length;
  return h;
}

// Histogram distance 0..1 (half the L1 distance).
export function histDist(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / 2;
}

export function meanLuma(f) {
  let s = 0;
  for (let i = 0; i < f.length; i++) s += f[i];
  return s / f.length;
}

// Pearson correlation of two equal-length arrays (layout similarity on 64×36 frames).
export function corr(a, b) {
  const n = a.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    sab += x * y;
    saa += x * x;
    sbb += y * y;
  }
  if (saa < 1e-6 && sbb < 1e-6) return Math.abs(ma - mb) < 8 ? 1 : 0; // two flat frames
  if (saa < 1e-6 || sbb < 1e-6) return 0;
  return sab / Math.sqrt(saa * sbb);
}

// Small stable digest of a span of frames, to tell whether a scene changed between takes.
export function spanDigest(fr, i0, i1) {
  let h = 2166136261;
  for (let i = i0; i < i1; i += 2) {
    const f = frame(fr, i);
    for (let k = 0; k < f.length; k += 7) {
      h ^= f[k] >> 3; // ignore tiny encoder noise
      h = Math.imul(h, 16777619);
    }
  }
  return (h >>> 0).toString(16);
}
