import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { BRAND } from "../brand.js";
import { findRoot, Repo } from "../store.js";
import { probe } from "../media.js";
import { api, configDir, download, remoteFor, tokenFor } from "../remote.js";
import { fail, fmtTime, parseTarget, sha256File, writeJsonSync } from "../util.js";
import { loadFrames, analysisFps, frame } from "./frames.js";
import { motionCurve, scenesOf, motionPeaks, holds } from "./analyze.js";
import { analyzeAudio, decodeAudio, loudness, localTranscript } from "./audio.js";
import { sheetsBatch, timelineImage } from "./sheets.js";
import { ensureDir, needFfmpeg, rel, rmDir } from "./ff.js";

export const PACK_VERSION = 1;

export function repoOrNull() {
  const root = findRoot();
  return root ? new Repo(root) : null;
}

export function cacheRoot(repo) {
  return repo ? repo.p("cache") : path.join(configDir(), "cache");
}

// Turn whatever the person gave us into a local video file.
//   ./file.mp4 · v3 (a saved version here) · handle/slug[@n] (a Retakes project) · https://… (yt-dlp)
export async function resolveVideo(input, repo, { remote: remoteOverride } = {}) {
  if (!input) fail("Name a video: a file, a version (v3), handle/slug[@n], or a URL.");
  if (fs.existsSync(input)) return { file: path.resolve(input), label: path.basename(input, path.extname(input)) };
  if (repo && /^v?\d+$/i.test(input)) {
    const v = repo.resolveRef(input);
    if (!v.render) fail(`v${v.n} has no render.`);
    if (repo.hasObj(v.render.h)) return { file: repo.objPath(v.render.h), label: `v${v.n}`, version: v };
    if (v.remote?.versionId) {
      const remote = remoteFor(repo);
      const out = path.join(cacheRoot(repo), "videos", `${v.remote.versionId}.mp4`);
      if (!fs.existsSync(out)) await download(remote, tokenFor(remote), `/media/${v.remote.versionId}/best`, out);
      return { file: out, label: `v${v.n}`, version: v };
    }
    fail(`The render of v${v.n} isn't on this machine.`);
  }
  if (/^https?:\/\//i.test(input)) {
    const known = remoteFor(repo, remoteOverride);
    if (input.startsWith(known)) return resolveProject(parseTarget(input), repo, known);
    const out = path.join(cacheRoot(repo), "downloads", `${input.replace(/[^a-z0-9]+/gi, "-").slice(-80)}.mp4`);
    if (!fs.existsSync(out)) {
      const has = spawnSync(process.platform === "win32" ? "where" : "which", ["yt-dlp"], { encoding: "utf8" });
      if (has.status !== 0) fail("To analyse a URL, install yt-dlp, or download the video and pass the file.");
      ensureDir(path.dirname(out));
      const r = spawnSync("yt-dlp", ["-f", "bv*[height<=1080]+ba/b[height<=1080]/b", "--merge-output-format", "mp4", "-o", out, input], { stdio: "inherit" });
      if (r.status !== 0 || !fs.existsSync(out)) fail("yt-dlp couldn't download that URL.");
    }
    return { file: out, label: "reference" };
  }
  if (/^@?[^/\s]+\/[^/\s]+$/.test(input)) return resolveProject(parseTarget(input), repo, remoteFor(repo, remoteOverride));
  fail(`Can't find "${input}". Pass a video file, v3, handle/slug[@n] or a URL.`);
}

async function resolveProject(target, repo, remote) {
  const token = tokenFor(remote);
  const p = await api(remote, "GET", `/api/p/${target.handle}/${target.slug}`, { token });
  const n = target.number ?? p.versions.find((v) => v.render || v.hasPreview)?.number;
  const v = p.versions.find((x) => x.number === n);
  if (!v) fail(`${target.handle}/${target.slug} has no version ${n ?? ""} with a video.`);
  const out = path.join(cacheRoot(repo), "videos", `${v.id}.mp4`);
  if (!fs.existsSync(out)) await download(remote, token, `/media/${v.id}/best`, out);
  return { file: out, label: `${target.handle}-${target.slug}-v${n}`, remoteVersion: v };
}

// Everything measurable about a video, cached by content hash.
export async function analyzeVideo(file, repo, { withAudio = true } = {}) {
  needFfmpeg();
  const hash = await sha256File(file);
  const key = hash.slice(0, 16);
  const info = probe(file);
  if (!info.duration) fail(`Can't read ${file} as a video.`);
  const fps = analysisFps(info);
  const fr = await loadFrames(file, { fps, cacheDir: path.join(cacheRoot(repo), "frames"), key });
  const d = motionCurve(fr);
  const { cuts, scenes } = scenesOf(fr, d, info.duration);
  let audio = null;
  if (withAudio && info.hasAudio) {
    const pcm = await decodeAudio(file);
    if (pcm) audio = { ...analyzeAudio(pcm, info.duration), loudness: loudness(file) };
  }
  return { file, hash, key, info, fps, fr, d, cuts, scenes, audio };
}

// How close each cut lands to a beat.
function beatAlignment(a) {
  if (!a.audio?.beats?.length || !a.cuts.length) return null;
  const frameSec = 1 / a.fps;
  const offs = a.cuts.map((c) => {
    const t = c.frame / a.fps;
    let best = Infinity;
    for (const b of a.audio.beats) if (Math.abs(b - t) < Math.abs(best)) best = b - t;
    return best;
  });
  const onBeat = offs.filter((o) => Math.abs(o) <= 2 * frameSec).length;
  return { onBeat, total: offs.length, offsets: offs.map((o) => Math.round(o * 1000)) };
}

export async function buildWatchPack(src, repo, { out, force = false, bursts = 8 } = {}) {
  const a = await analyzeVideo(src.file, repo);
  const dir = out ?? (repo ? repo.p("watch", `${src.label}-${a.key.slice(0, 8)}`) : path.resolve(`${src.label}.watch`));
  const meta = path.join(dir, "watch.json");
  if (!force && fs.existsSync(meta)) {
    try {
      const prev = JSON.parse(fs.readFileSync(meta, "utf8"));
      if (prev.hash === a.hash && prev.packVersion === PACK_VERSION) return { dir, cached: true, a };
    } catch {
      /* rebuild */
    }
  }
  rmDir(dir);
  ensureDir(dir);
  const tmp = ensureDir(path.join(dir, ".tmp"));
  const { info, fps, scenes, cuts, d } = a;
  const duration = info.duration;
  const opts = { fps, duration, tmp };

  const groups = [];
  // 1. Overview: evenly spaced frames across the whole video.
  const nOver = Math.max(12, Math.min(48, Math.round(duration / 1.25)));
  const overTimes = Array.from({ length: nOver }, (_, i) => ((i + 0.5) * duration) / nOver);
  groups.push({ times: overTimes, cols: 8, width: 240, out: path.join(dir, "overview.jpg") });

  // 2. One strip per scene.
  for (const s of scenes) {
    const k = s.duration < 0.4 ? 2 : Math.max(3, Math.min(6, Math.round(s.duration / 0.45)));
    const pad = Math.min(0.04, s.duration / 4);
    const times = Array.from({ length: k }, (_, i) => s.start + pad + (i * (s.duration - 2 * pad)) / Math.max(1, k - 1));
    const f = path.join(dir, "scenes", `s${String(s.index).padStart(2, "0")}.jpg`);
    groups.push({ times, cols: k, width: 320, out: f });
    s.sheet = rel(f);
    s.sampleTimes = times.map((t) => Math.round(t * 1000) / 1000);
  }

  // 3. Bursts: every frame through transitions and the busiest moves.
  const peaks = motionPeaks(a.fr, d, cuts, bursts);
  const burstAt = [
    ...cuts.filter((c) => c.kind === "transition").map((c) => ({ t: c.frame / fps, why: "transition", span: Math.max(0.5, (c.to - c.from + 6) / fps) })),
    ...peaks.map((p) => ({ t: p.t, why: "motion peak", span: 0.6 })),
  ]
    .sort((x, y) => x.t - y.t)
    .slice(0, bursts);
  const burstList = [];
  for (const [i, b] of burstAt.entries()) {
    const n = Math.min(24, Math.max(12, Math.round(b.span * fps)));
    const t0 = Math.max(0, b.t - (n / fps) * 0.4);
    const times = Array.from({ length: n }, (_, k) => t0 + k / fps);
    const f = path.join(dir, "bursts", `b${String(i + 1).padStart(2, "0")}.jpg`);
    groups.push({ times, cols: 6, width: 280, out: f });
    burstList.push({ file: rel(f), why: b.why, from: Math.round(t0 * 1000) / 1000, to: Math.round((t0 + (n - 1) / fps) * 1000) / 1000, frames: n });
  }

  sheetsBatch(a.file, groups, opts);

  // 4. Timeline strip and audio.
  await timelineImage(path.join(dir, "timeline.png"), { duration, motion: d, fps, cuts, scenes, audio: a.audio });
  let transcript = null;
  if (a.audio && localTranscript(a.file, dir)) {
    const srt = fs.readdirSync(dir).find((f) => f.endsWith(".srt"));
    if (srt) {
      fs.renameSync(path.join(dir, srt), path.join(dir, "transcript.srt"));
      transcript = "transcript.srt";
    }
  }
  rmDir(tmp);

  const align = beatAlignment(a);
  const still = holds(a.fr, d);
  const data = {
    packVersion: PACK_VERSION,
    source: src.label,
    file: a.file,
    hash: a.hash,
    duration,
    width: info.width,
    height: info.height,
    fps: info.fps,
    analysisFps: fps,
    hasAudio: !!info.hasAudio,
    scenes: scenes.map(({ startFrame, endFrame, ...s }) => s),
    cuts: cuts.map((c) => ({ t: Math.round((c.frame / fps) * 1000) / 1000, kind: c.kind, frames: c.frames })),
    holds: still,
    bursts: burstList,
    audio: a.audio ? { bpm: a.audio.bpm, beats: a.audio.beats, hits: a.audio.hits, silences: a.audio.silences, loudness: a.audio.loudness, cutsOnBeat: align, transcript } : null,
  };
  writeJsonSync(meta, data);
  fs.writeFileSync(path.join(dir, "WATCH.md"), watchMd(data, dir));
  fs.writeFileSync(path.join(dir, "cuesheet.md"), cueSheetMd(data));
  return { dir, cached: false, a, data };
}

const t2 = (t) => fmtTime(t);

function watchMd(w, dir) {
  const r = (p) => path.relative(dir, path.resolve(p)).split(path.sep).join("/");
  const lines = [];
  lines.push(`# Watch pack: ${w.source}`);
  lines.push("");
  lines.push(`${w.duration.toFixed(2)} s · ${w.width}×${w.height} · ${w.fps} fps · ${w.scenes.length} shots · ${w.hasAudio ? "audio" : "no audio"}`);
  if (w.audio) {
    const l = w.audio.loudness ?? {};
    lines.push(`Audio: ${w.audio.bpm ? `~${w.audio.bpm} BPM` : "no steady tempo"} · ${l.integratedLufs ?? "?"} LUFS · peak ${l.truePeakDbtp ?? "?"} dBTP · ${w.audio.hits.length} hits${w.audio.cutsOnBeat ? ` · ${w.audio.cutsOnBeat.onBeat}/${w.audio.cutsOnBeat.total} cuts within 2 frames of a beat` : ""}`);
  }
  lines.push("");
  lines.push("## How to read this (cheapest first)");
  lines.push("1. `timeline.png`: the whole video as one strip. Green = how much the picture moves per frame, blue = audio energy, grey ticks = beats, orange ticks = hits, red lines = hard cuts, amber spans = transitions. Numbers on top are shot numbers.");
  lines.push("2. `overview.jpg`: evenly spaced frames, timestamps burned in. Enough to understand the story and the look.");
  lines.push("3. The shot table below, then `scenes/sNN.jpg` only for the shots you're working on (left to right in time).");
  lines.push("4. `bursts/bNN.jpg`: every single frame through a transition or fast move. Read these for easing, overshoot and exact timing; they're the motion an image model can't infer from a few stills.");
  lines.push("");
  lines.push("Times are seconds from the start. Frame = round(time × fps).");
  lines.push("");
  lines.push("## Shots");
  lines.push("| # | start | length | in | motion | look (palette) | sheet |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const s of w.scenes) lines.push(`| ${s.index} | ${t2(s.start)} | ${s.duration.toFixed(2)}s | ${s.in} | ${s.motionLabel} | ${s.palette.slice(0, 4).map((p) => p.hex).join(" ")} | ${r(s.sheet)} |`);
  if (w.bursts.length) {
    lines.push("");
    lines.push("## Bursts (every frame)");
    for (const b of w.bursts) lines.push(`- ${r(b.file)}: ${t2(b.from)} → ${t2(b.to)}, ${b.frames} frames (${b.why})`);
  }
  if (w.holds.length) {
    lines.push("");
    lines.push(`## Holds (picture still for 0.6 s+)\n${w.holds.map((h) => `${t2(h.start)}–${t2(h.end)}`).join(" · ")}`);
  }
  if (w.audio) {
    lines.push("");
    lines.push("## Audio");
    if (w.audio.beats.length) lines.push(`- Beats (first 16): ${w.audio.beats.slice(0, 16).map((b) => b.toFixed(2)).join(", ")}${w.audio.beats.length > 16 ? " …" : ""}`);
    lines.push(`- Strongest hits: ${[...w.audio.hits].sort((a, b) => b.strength - a.strength).slice(0, 12).sort((a, b) => a.t - b.t).map((h) => h.t.toFixed(2)).join(", ") || "none"}`);
    if (w.audio.silences.length) lines.push(`- Silences: ${w.audio.silences.map((s) => `${s.start.toFixed(2)}–${s.end.toFixed(2)}`).join(", ")}`);
    lines.push(`- Transcript: ${w.audio.transcript ? "`transcript.srt` (local Whisper)" : "none (install openai-whisper locally to get one, or ask the person for the script)"}`);
    lines.push("- What the sound *is* (voice, genre, SFX character) can't be measured here: describe it from the beat/hit pattern and ask the person if it matters.");
  }
  lines.push("");
  lines.push("Next: fill `cuesheet.md` (what's on screen, text, motion, sound per shot) from the sheets.");
  return lines.join("\n") + "\n";
}

function cueSheetMd(w) {
  const lines = [`# Cue sheet: ${w.source}`, "", "Measured columns are filled in; write the rest from the scene strips and bursts. Keep it terse.", ""];
  lines.push("| # | start | end | length | in | motion | on screen | text | motion notes | sound |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const s of w.scenes) lines.push(`| ${s.index} | ${t2(s.start)} | ${t2(s.end)} | ${s.duration.toFixed(2)}s | ${s.in} | ${s.motionLabel} |  |  |  |  |`);
  return lines.join("\n") + "\n";
}

// Downsampled frames of a scene at relative positions, for comparing two videos.
export function sceneSamples(a, s, positions) {
  const n = s.endFrame - s.startFrame;
  return positions.map((p) => frame(a.fr, Math.min(a.fr.count - 1, s.startFrame + Math.round(p * Math.max(0, n - 1)))));
}

export { BRAND };
