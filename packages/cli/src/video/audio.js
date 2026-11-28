import { spawnSync } from "node:child_process";
import { ffRead, ffStats } from "./ff.js";

const SR = 11025;
const WIN = 1024;
const HOP = 256;
const round = (x, p = 3) => Math.round(x * 10 ** p) / 10 ** p;

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k];
        const ai = im[i + k];
        const br = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const bi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ar + br;
        im[i + k] = ai + bi;
        re[i + k + len / 2] = ar - br;
        im[i + k + len / 2] = ai - bi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

export async function decodeAudio(video) {
  try {
    const buf = await ffRead(["-i", video, "-vn", "-ac", "1", "-ar", String(SR), "-f", "s16le", "-"]);
    if (buf.length < SR) return null;
    const pcm = new Float32Array(buf.length >> 1);
    for (let i = 0; i < pcm.length; i++) pcm[i] = buf.readInt16LE(i * 2) / 32768;
    return pcm;
  } catch {
    return null;
  }
}

// Loudness as platforms measure it (EBU R128).
export function loudness(video) {
  const err = ffStats(["-i", video, "-vn", "-af", "ebur128=peak=true"]);
  const summary = err.slice(err.lastIndexOf("Summary:"));
  const pick = (re) => {
    const m = re.exec(summary);
    return m ? Number(m[1]) : null;
  };
  return {
    integratedLufs: pick(/I:\s+(-?[\d.]+) LUFS/),
    lra: pick(/LRA:\s+(-?[\d.]+) LU/),
    truePeakDbtp: pick(/Peak:\s+(-?[\d.]+) dBFS/),
  };
}

export function analyzeAudio(pcm, duration) {
  const frames = Math.max(0, Math.floor((pcm.length - WIN) / HOP));
  const hopSec = HOP / SR;
  const energy = new Float32Array(frames);
  const flux = new Float32Array(frames);
  const re = new Float32Array(WIN);
  const im = new Float32Array(WIN);
  let prev = new Float32Array(WIN / 2);
  const hann = Float32Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1)));
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = 0; i < WIN; i++) {
      const x = pcm[f * HOP + i];
      e += x * x;
      re[i] = x * hann[i];
      im[i] = 0;
    }
    energy[f] = 10 * Math.log10(e / WIN + 1e-10);
    fft(re, im);
    const mag = new Float32Array(WIN / 2);
    let fl = 0;
    for (let k = 1; k < WIN / 2; k++) {
      mag[k] = Math.log1p(100 * Math.hypot(re[k], im[k]));
      const diff = mag[k] - prev[k];
      if (diff > 0) fl += diff;
    }
    flux[f] = fl;
    prev = mag;
  }
  // Normalise onset strength.
  let mx = 0;
  for (const v of flux) mx = Math.max(mx, v);
  const onset = flux.map((v) => (mx ? v / mx : 0));
  const mean = onset.reduce((a, b) => a + b, 0) / Math.max(1, onset.length);

  // Tempo: autocorrelation of the onset envelope between 60 and 190 BPM, biased toward 120.
  let best = { bpm: null, score: -Infinity, lag: 0 };
  const minLag = Math.round(60 / 190 / hopSec);
  const maxLag = Math.round(60 / 60 / hopSec);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = lag; i < onset.length; i++) s += (onset[i] - mean) * (onset[i - lag] - mean);
    const bpm = 60 / (lag * hopSec);
    const w = Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2);
    if (s * w > best.score) best = { bpm, score: s * w, lag };
  }
  let beats = [];
  let bpm = null;
  if (best.lag && best.score > 0) {
    bpm = round(best.bpm, 1);
    const period = best.lag;
    let bestPhase = 0;
    let bestSum = -1;
    for (let ph = 0; ph < period; ph++) {
      let s = 0;
      for (let i = ph; i < onset.length; i += period) s += onset[i];
      if (s > bestSum) {
        bestSum = s;
        bestPhase = ph;
      }
    }
    // Let each beat snap to the strongest onset within ±10% of the period.
    for (let i = bestPhase; i < onset.length; i += period) {
      let j = i;
      const r = Math.max(1, Math.round(period * 0.1));
      for (let k = Math.max(0, i - r); k <= Math.min(onset.length - 1, i + r); k++) if (onset[k] > onset[j]) j = k;
      beats.push(round(j * hopSec + WIN / 2 / SR));
    }
    beats = beats.filter((t) => t <= (duration || Infinity));
  }

  // Hits: strong onsets (impacts, whooshes, drum hits) — the moments SFX and cuts tend to sit on.
  const hits = [];
  const W = Math.round(0.12 / hopSec);
  for (let i = 1; i < onset.length - 1; i++) {
    if (onset[i] < 0.35) continue;
    let top = true;
    for (let k = Math.max(0, i - W); k <= Math.min(onset.length - 1, i + W); k++) if (onset[k] > onset[i]) top = false;
    if (top) hits.push({ t: round(i * hopSec + WIN / 2 / SR), strength: round(onset[i], 2) });
  }

  // Silences below -45 dBFS for at least 0.3 s.
  const silences = [];
  let a = -1;
  for (let f = 0; f <= frames; f++) {
    const quiet = f < frames && energy[f] < -45;
    if (quiet && a < 0) a = f;
    if (!quiet && a >= 0) {
      if ((f - a) * hopSec >= 0.3) silences.push({ start: round(a * hopSec), end: round(f * hopSec) });
      a = -1;
    }
  }
  // Energy envelope at 20 Hz for the timeline image.
  const step = Math.max(1, Math.round(0.05 / hopSec));
  const envelope = [];
  for (let f = 0; f < frames; f += step) {
    let m = -100;
    for (let k = f; k < Math.min(frames, f + step); k++) m = Math.max(m, energy[k]);
    envelope.push(round(m, 1));
  }
  return { bpm, beats, hits, silences, envelope, envelopeHz: round(1 / (step * hopSec), 2) };
}

// Optional transcript with a locally installed Whisper (openai-whisper CLI). Never calls an API.
export function localTranscript(video, outDir) {
  const has = spawnSync(process.platform === "win32" ? "where" : "which", ["whisper"], { encoding: "utf8" });
  if (has.status !== 0) return null;
  const r = spawnSync("whisper", [video, "--model", "base", "--output_format", "srt", "--output_dir", outDir, "--fp16", "False"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? "whisper" : null;
}
