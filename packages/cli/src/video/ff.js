import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fail } from "../util.js";
import { hasFfmpeg } from "../media.js";

export function needFfmpeg() {
  if (!hasFfmpeg()) fail("ffmpeg and ffprobe must be on PATH for video analysis (https://ffmpeg.org/download.html).");
}

// Run ffmpeg and collect stdout as one Buffer (raw frames, PCM).
export function ffRead(args) {
  return new Promise((resolve, reject) => {
    const p = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args], { stdio: ["ignore", "pipe", "pipe"] });
    const out = [];
    let err = "";
    p.stdout.on("data", (d) => out.push(d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`ffmpeg: ${err.trim().split("\n").pop()}`))));
  });
}

// Run ffmpeg feeding a Buffer on stdin (raw RGB images we draw ourselves).
export function ffWrite(args, input) {
  return new Promise((resolve, reject) => {
    const p = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["pipe", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg: ${err.trim().split("\n").pop()}`))));
    p.stdin.end(input);
  });
}

export function ffRun(args) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`ffmpeg: ${(r.stderr || "").trim().split("\n").pop()}`);
  return r;
}

// stderr of a run whose output is discarded (filters that print stats, like ebur128).
export function ffStats(args) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", ...args, "-f", "null", "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return r.stderr || "";
}

// A font file for burned-in labels. ffmpeg's default font needs fontconfig, which many
// Windows builds lack, so point at a real file.
let fontCache;
export function labelFont() {
  if (fontCache !== undefined) return fontCache;
  const candidates = [
    "C:/Windows/Fonts/consola.ttf",
    "C:/Windows/Fonts/arial.ttf",
    "/System/Library/Fonts/Menlo.ttc",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/Library/Fonts/Arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
    "/usr/share/fonts/TTF/DejaVuSansMono.ttf",
    "/usr/share/fonts/dejavu/DejaVuSansMono.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
  ];
  fontCache = candidates.find((f) => fs.existsSync(f)) ?? null;
  return fontCache;
}

// drawtext filter (or nothing when no font is found). `text` may use ffmpeg expansions like %{pts}.
export function drawtext(text, { size = 18, x = "8", y = "8", box = true } = {}) {
  const font = labelFont();
  if (!font) return null;
  const ff = font.replace(/\\/g, "/").replace(/:/g, "\\:");
  return `drawtext=fontfile='${ff}':text='${text}':fontsize=${size}:fontcolor=white:x=${x}:y=${y}${box ? ":box=1:boxcolor=black@0.62:boxborderw=5" : ""}`;
}

export const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/'/g, "\u2019").replace(/:/g, "\\:").replace(/%/g, "\\%").replace(/,/g, "\\,");

export function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export function rmDir(d) {
  fs.rmSync(d, { recursive: true, force: true });
}

export const rel = (p) => path.relative(process.cwd(), p).split(path.sep).join("/") || ".";
