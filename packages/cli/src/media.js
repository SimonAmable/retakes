import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const VIDEO_EXT = [".mp4", ".mov", ".webm", ".mkv", ".m4v"];

let ffmpegOk = null;
export function hasFfmpeg() {
  if (ffmpegOk === null) {
    const a = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" });
    const b = spawnSync("ffprobe", ["-version"], { stdio: "ignore" });
    ffmpegOk = a.status === 0 && b.status === 0;
  }
  return ffmpegOk;
}

export function probe(file) {
  if (!hasFfmpeg()) return {};
  const r = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", file], { encoding: "utf8" });
  if (r.status !== 0) return {};
  try {
    const j = JSON.parse(r.stdout);
    const v = (j.streams || []).find((s) => s.codec_type === "video") || {};
    const [num, den] = String(v.avg_frame_rate || v.r_frame_rate || "0/1").split("/").map(Number);
    return {
      duration: Number(j.format?.duration) || Number(v.duration) || null,
      width: v.width || null,
      height: v.height || null,
      fps: den ? Math.round((num / den) * 1000) / 1000 : null,
      hasAudio: (j.streams || []).some((s) => s.codec_type === "audio"),
    };
  } catch {
    return {};
  }
}

function run(args) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${(r.stderr || "").trim().split("\n").pop()}`);
}

export function makePoster(file, out, at) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  run(["-ss", String(Math.max(0, at)), "-i", file, "-frames:v", "1", "-vf", "scale='min(1280,iw)':-2", "-q:v", "3", out]);
}

// A small 540p H.264 proxy: what the web player streams, and what survives when an
// old full-quality render is pruned on the free tier.
export function makePreview(file, out) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  run([
    "-i", file,
    "-vf", "scale=-2:'min(540,ih)'",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "96k",
    "-movflags", "+faststart",
    out,
  ]);
}

// A still of one moment with the commented region boxed, for agents to look at.
export function makeMarkedFrame(file, out, t, x, y) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const filters = ["scale='min(1600,iw)':-2"];
  if (x != null && y != null) {
    const bw = "iw*0.14";
    const bh = "ih*0.14";
    filters.push(`drawbox=x=iw*${x}-${bw}/2:y=ih*${y}-${bh}/2:w=${bw}:h=${bh}:color=0xff3b6b@0.95:t=6`);
  }
  run(["-ss", String(Math.max(0, t)), "-i", file, "-frames:v", "1", "-vf", filters.join(","), "-q:v", "3", out]);
}
