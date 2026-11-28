import fs from "node:fs";
import path from "node:path";
import { BRAND } from "../brand.js";
import { getAdapter, findRender } from "../adapters/index.js";
import { locateGeneric } from "../adapters/locate.js";
import { analyzeVideo, buildWatchPack, repoOrNull, resolveVideo } from "../video/pack.js";
import { compare } from "../video/match.js";
import { rel } from "../video/ff.js";
import { c, fail, fmtTime, sha256File } from "../util.js";

// retake watch <video>: turn a video into things an image-reading agent can study.
export async function watch(args) {
  const repo = repoOrNull();
  const src = await resolveVideo(args.positionals[0], repo, { remote: args.values.remote });
  const t0 = Date.now();
  const { dir, cached, a } = await buildWatchPack(src, repo, {
    out: args.values.out ? path.resolve(args.values.out) : undefined,
    force: Boolean(args.values.force),
    bursts: args.values.bursts ? Number(args.values.bursts) : 8,
  });
  const w = JSON.parse(fs.readFileSync(path.join(dir, "watch.json"), "utf8"));
  if (args.values.json) return console.log(JSON.stringify(w, null, 2));
  console.log(`${c.green("✓")} Watch pack ${cached ? "(cached)" : `built in ${((Date.now() - t0) / 1000).toFixed(1)}s`}: ${c.cyan(rel(dir))}`);
  console.log(c.dim(`  ${w.duration.toFixed(2)}s · ${w.width}×${w.height} · ${w.scenes.length} shots · ${w.bursts.length} bursts${w.audio ? ` · ${w.audio.bpm ? `~${w.audio.bpm} BPM` : "no steady beat"} · ${w.audio.loudness?.integratedLufs ?? "?"} LUFS` : " · no audio"}`));
  console.log(`  Start with ${c.cyan(rel(path.join(dir, "WATCH.md")))}, then timeline.png and overview.jpg.`);
  void a;
}

function workingRender(repo) {
  const adapter = getAdapter(repo.config.engine);
  return findRender(repo.root, adapter)?.path ?? null;
}

// retake match <reference> [yours]: score your render against a reference, shot by shot.
export async function match(args) {
  const repo = repoOrNull();
  const [refIn, candIn] = args.positionals;
  if (!refIn) fail(`Usage: ${BRAND.bin} match <reference> [your video]`);
  const ref = await resolveVideo(refIn, repo, { remote: args.values.remote });
  let cand;
  if (candIn) cand = await resolveVideo(candIn, repo, { remote: args.values.remote });
  else {
    const f = repo && workingRender(repo);
    if (!f) fail("Name your video too, or run this inside a project that has a render.");
    cand = { file: f, label: path.basename(f, path.extname(f)) };
  }
  const A = await analyzeVideo(ref.file, repo, { withAudio: false });
  const B = await analyzeVideo(cand.file, repo, { withAudio: false });
  const outDir = args.values.out ? path.resolve(args.values.out) : repo ? repo.p("match", `${ref.label}-${A.key.slice(0, 8)}`) : path.resolve(`match-${ref.label}`);
  const { rows, overall } = await compare(A, B, {
    mode: "match",
    outDir,
    stateFile: path.join(outDir, "state.json"),
    threshold: args.values.threshold ? Number(args.values.threshold) : 0.75,
    all: Boolean(args.values.all),
    labels: [ref.label, cand.label],
  });
  if (args.values.json) return console.log(fs.readFileSync(path.join(outDir, "match.json"), "utf8"));
  const look = rows.filter((r) => r.status === "check").sort((x, y) => x.score - y.score);
  const unchanged = rows.filter((r) => r.status === "unchanged").length;
  console.log(`${c.bold(`Match ${overall}`)} ${c.dim(`(${cand.label} vs ${ref.label}; ${A.scenes.length} → ${B.scenes.length} shots)`)}`);
  for (const r of look.slice(0, 8)) console.log(`  ${c.yellow("check")} shot ${r.ref.index} @ ${fmtTime(r.ref.start)}  score ${r.score}  layout ${r.layout} motion ${r.motion} color ${r.color} timing ${r.timing}${r.image ? c.dim(`  ${r.image}`) : ""}`);
  const miss = rows.filter((r) => r.status === "missing").length;
  const extra = rows.filter((r) => r.status === "extra").length;
  if (miss || extra) console.log(c.dim(`  ${miss} shot${miss === 1 ? "" : "s"} missing, ${extra} extra`));
  if (unchanged) console.log(c.dim(`  ${unchanged} shot${unchanged === 1 ? "" : "s"} unchanged since the last check (no new images)`));
  console.log(`  Report: ${c.cyan(rel(path.join(outDir, "MATCH.md")))}`);
}

// retake vdiff [a] [b]: what visibly changed between two takes, with images only for those shots.
export async function vdiff(args) {
  const repo = repoOrNull();
  if (!repo) fail(`Run this inside a ${BRAND.name} project.`);
  const versions = repo.versions().filter((v) => v.render);
  const [aIn, bIn] = args.positionals;
  let b;
  let bVersion = null;
  if (bIn) {
    b = await resolveVideo(bIn, repo);
    bVersion = b.version ?? null;
  } else {
    const f = workingRender(repo);
    const headRender = versions.find((v) => v.n === repo.config.head)?.render;
    if (f && (!headRender || (await sha256File(f)) !== headRender.h)) b = { file: f, label: "working" };
    else {
      bVersion = versions.filter((v) => v.n <= (repo.config.head ?? Infinity)).pop();
      if (!bVersion) fail("No renders to compare yet.");
      b = await resolveVideo(`v${bVersion.n}`, repo);
    }
  }
  let a;
  if (aIn) a = await resolveVideo(aIn, repo);
  else {
    const before = bVersion ? versions.filter((v) => v.n < bVersion.n).pop() : versions.filter((v) => v.n <= (repo.config.head ?? Infinity)).pop();
    if (!before) fail("Nothing earlier to compare with.");
    a = await resolveVideo(`v${before.n}`, repo);
  }
  const A = await analyzeVideo(a.file, repo, { withAudio: false });
  const B = await analyzeVideo(b.file, repo, { withAudio: false });
  const timeline = bVersion?.timeline?.length ? bVersion.timeline : getAdapter(repo.config.engine).timeline?.((r) => {
    try {
      return fs.readFileSync(path.join(repo.root, ...r.split("/")), "utf8");
    } catch {
      return null;
    }
  }) ?? [];
  const sceneName = (t) => {
    const w = locateGeneric(timeline, t);
    return w ? `${w.file ?? w.scene}` : null;
  };
  const outDir = repo.p("vdiff", `${a.label}-${b.label}`);
  const { rows } = await compare(A, B, { mode: "takes", outDir, labels: [a.label, b.label], sceneName });
  const changed = rows.filter((r) => !["same", "shifted"].includes(r.status));
  console.log(`${c.bold(`${a.label} → ${b.label}`)}: ${changed.length} of ${rows.length} shots changed`);
  for (const r of changed) {
    const s = r.cand ?? r.ref;
    console.log(`  ${c.yellow(r.status.padEnd(17))} ${fmtTime(s.start)} (${s.duration.toFixed(2)}s)${sceneName(s.start + s.duration / 2) ? c.dim(`  ${sceneName(s.start + s.duration / 2)}`) : ""}${r.image ? c.dim(`  ${r.image}`) : ""}`);
  }
  console.log(`  Report: ${c.cyan(rel(path.join(outDir, "VDIFF.md")))}`);
}
