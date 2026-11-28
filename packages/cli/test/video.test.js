import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { loadFrames } from "../src/video/frames.js";
import { motionCurve, scenesOf } from "../src/video/analyze.js";
import { analyzeAudio, decodeAudio } from "../src/video/audio.js";
import { alignScenes } from "../src/video/match.js";

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "retakes-test-"));

// 1 s red → 1.5 s test pattern → 0.5 s dissolve → 1 s blue, with a 120 BPM click track.
function makeVideo(file) {
  const r = spawnSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", "color=c=red:s=320x180:r=30:d=1",
    "-f", "lavfi", "-i", "testsrc=s=320x180:r=30:d=2",
    "-f", "lavfi", "-i", "color=c=blue:s=320x180:r=30:d=1.5",
    "-f", "lavfi", "-i", "aevalsrc='if(lt(mod(t\\,0.5)\\,0.03)\\,sin(2*PI*1000*t)\\,0)':s=44100:d=4",
    "-filter_complex", "[0][1]concat=n=2:v=1,settb=1/30,fps=30[a];[2]settb=1/30,fps=30[b];[a][b]xfade=transition=fade:duration=0.5:offset=2.5,format=yuv420p[v]",
    "-map", "[v]", "-map", "3", "-c:v", "libx264", "-c:a", "aac", "-shortest", file,
  ]);
  return r.status === 0;
}

test("cuts, transitions and tempo on a synthetic video", { skip: !hasFfmpeg }, async () => {
  const file = path.join(tmp, "t.mp4");
  assert.ok(makeVideo(file), "ffmpeg built the test video");
  const fr = await loadFrames(file, { fps: 30 });
  const d = motionCurve(fr);
  const { cuts, scenes } = scenesOf(fr, d, fr.count / 30);
  const hard = cuts.find((c) => c.kind === "cut");
  assert.ok(hard && Math.abs(hard.frame / 30 - 1) < 0.05, `hard cut near 1.0s, got ${hard && hard.frame / 30}`);
  const soft = cuts.find((c) => c.kind === "transition");
  assert.ok(soft && Math.abs(soft.frame / 30 - 2.75) < 0.25, `dissolve near 2.75s, got ${soft && soft.frame / 30}`);
  assert.equal(scenes.length, 3);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(scenes[0].palette[0].hex.slice(i, i + 2), 16));
  assert.ok(r > 200 && g < 80 && b < 80, `first shot is red, got ${scenes[0].palette[0].hex}`);
  const pcm = await decodeAudio(file);
  const a = analyzeAudio(pcm, 4);
  assert.ok(a.bpm && Math.abs(a.bpm - 120) < 3, `~120 BPM, got ${a.bpm}`);
});

test("shot alignment survives a dropped shot", () => {
  const mk = (durs) => {
    let t = 0;
    return durs.map((dur, i) => {
      const s = { index: i + 1, start: t, duration: dur, palette: [{ hex: "#808080", share: 1 }], startFrame: 0, endFrame: 1 };
      t += dur;
      return s;
    });
  };
  const flat = { fr: { gray: new Uint8Array(64 * 36).fill(128), count: 1 } };
  const A = { ...flat, scenes: mk([1, 2, 0.5, 3]) };
  const B = { ...flat, scenes: mk([1, 2, 3]) };
  const pairs = alignScenes(A, B);
  const dropped = pairs.find((p) => !p.cand);
  assert.equal(dropped?.ref.duration, 0.5);
  assert.equal(pairs.filter((p) => p.ref && p.cand).length, 3);
});
