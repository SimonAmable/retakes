import fs from "node:fs";
import path from "node:path";
import { corr, mad, SIG_W } from "./frames.js";
import { sceneSamples } from "./pack.js";
import { pairSheet } from "./sheets.js";
import { ensureDir, rel, rmDir } from "./ff.js";
import { fmtTime, readJsonSync, writeJsonSync } from "../util.js";

const round = (x, p = 2) => Math.round(x * 10 ** p) / 10 ** p;
const POS = [0.12, 0.31, 0.5, 0.69, 0.88];

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function colorScore(pa, pb) {
  if (!pa.length || !pb.length) return 0.5;
  let s = 0;
  let w = 0;
  for (const c of pa) {
    const x = rgb(c.hex);
    let best = Infinity;
    for (const d of pb) best = Math.min(best, Math.hypot(...x.map((v, i) => v - rgb(d.hex)[i])));
    s += c.share * best;
    w += c.share;
  }
  return Math.max(0, 1 - ((s / Math.max(w, 1e-6)) / 441) * 2.2);
}

function layoutScore(A, sa, B, sb) {
  const fa = sceneSamples(A, sa, POS);
  const fb = sceneSamples(B, sb, POS);
  let s = 0;
  for (let i = 0; i < POS.length; i++) s += Math.max(0, corr(fa[i], fb[i]));
  return s / POS.length;
}

function contentDiff(A, sa, B, sb) {
  const pos = Array.from({ length: 12 }, (_, i) => (i + 0.5) / 12);
  const fa = sceneSamples(A, sa, pos);
  const fb = sceneSamples(B, sb, pos);
  let s = 0;
  for (let i = 0; i < pos.length; i++) s += mad(fa[i], fb[i]);
  return s / pos.length;
}

function motionScore(sa, sb) {
  if (sa.motion < 0.4 && sb.motion < 0.4) return 1;
  const n = sa.profile.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += sa.profile[i];
    mb += sb.profile[i];
  }
  ma /= n;
  mb /= n;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    ab += (sa.profile[i] - ma) * (sb.profile[i] - mb);
    aa += (sa.profile[i] - ma) ** 2;
    bb += (sb.profile[i] - mb) ** 2;
  }
  const r = aa > 1e-6 && bb > 1e-6 ? ab / Math.sqrt(aa * bb) : 0;
  const energy = Math.min(sa.motion, sb.motion) / Math.max(sa.motion, sb.motion, 1e-6);
  return 0.6 * ((r + 1) / 2) + 0.4 * energy;
}

// Pair up the shots of two videos (Needleman–Wunsch): handles added, dropped and split shots.
export function alignScenes(A, B) {
  const R = A.scenes;
  const C = B.scenes;
  const m = R.length;
  const n = C.length;
  const sim = Array.from({ length: m }, (_, i) =>
    Array.from({ length: n }, (_, j) => {
      const dur = Math.min(R[i].duration, C[j].duration) / Math.max(R[i].duration, C[j].duration, 1e-6);
      return 0.45 * layoutScore(A, R[i], B, C[j]) + 0.35 * dur + 0.2 * colorScore(R[i].palette, C[j].palette);
    }),
  );
  const GAP = -0.25;
  const S = Array.from({ length: m + 1 }, () => new Float64Array(n + 1));
  const T = Array.from({ length: m + 1 }, () => new Uint8Array(n + 1));
  for (let i = 1; i <= m; i++) {
    S[i][0] = i * GAP;
    T[i][0] = 1;
  }
  for (let j = 1; j <= n; j++) {
    S[0][j] = j * GAP;
    T[0][j] = 2;
  }
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++) {
      const diag = S[i - 1][j - 1] + sim[i - 1][j - 1] - 0.35;
      const up = S[i - 1][j] + GAP;
      const left = S[i][j - 1] + GAP;
      if (diag >= up && diag >= left) {
        S[i][j] = diag;
        T[i][j] = 0;
      } else if (up >= left) {
        S[i][j] = up;
        T[i][j] = 1;
      } else {
        S[i][j] = left;
        T[i][j] = 2;
      }
    }
  const pairs = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    const t = i > 0 && j > 0 ? T[i][j] : i > 0 ? 1 : 2;
    if (t === 0) pairs.push({ ref: R[--i], cand: C[--j] });
    else if (t === 1) pairs.push({ ref: R[--i], cand: null });
    else pairs.push({ ref: null, cand: C[--j] });
  }
  return pairs.reverse();
}

// 16×9 thumbnails of the candidate's side of a pair: "did this shot change since last time?"
function thumb(A, s) {
  return sceneSamples(A, s, POS).map((f) => {
    const out = [];
    for (let y = 0; y < 9; y++)
      for (let x = 0; x < 16; x++) {
        let v = 0;
        for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) v += f[(y * 4 + dy) * SIG_W + x * 4 + dx];
        out.push(Math.round(v / 16));
      }
    return out;
  });
}

const sameThumb = (a, b) => {
  if (!a || !b || a.length !== b.length) return false;
  let s = 0;
  let n = 0;
  for (let i = 0; i < a.length; i++) for (let k = 0; k < a[i].length; k++, n++) s += Math.abs(a[i][k] - b[i][k]);
  return s / n < 2;
};

export async function compare(A, B, { mode, outDir, stateFile, threshold = 0.75, all = false, labels, sceneName }) {
  const fps = B.fps;
  const frameSec = 1 / fps;
  const prev = stateFile ? readJsonSync(stateFile, null) : null;
  const prevByRef = prev && prev.refHash === A.hash ? prev.scenes : {};
  const pairs = alignScenes(A, B);
  const rows = [];
  const state = { refHash: A.hash, candHash: B.hash, at: new Date().toISOString(), scenes: {} };
  ensureDir(outDir);
  for (const f of fs.readdirSync(outDir)) if (/^p\d+\.jpg$/.test(f)) fs.rmSync(path.join(outDir, f));
  const tmp = ensureDir(path.join(outDir, ".tmp"));

  for (const { ref, cand } of pairs) {
    if (!cand) {
      rows.push({ ref, cand: null, status: mode === "takes" ? "removed" : "missing", score: 0 });
      continue;
    }
    if (!ref) {
      rows.push({ ref: null, cand, status: mode === "takes" ? "added" : "extra", score: 0 });
      continue;
    }
    const th = thumb(B, cand);
    const before = prevByRef[ref.index];
    const unchanged = before && sameThumb(before.thumb, th) && Math.abs(before.candStart - cand.start) < frameSec / 2;
    const row = {
      ref,
      cand,
      startDelta: round(cand.start - ref.start, 3),
      durDelta: round(cand.duration - ref.duration, 3),
      transition: ref.in === cand.in || ref.in.split(" ")[0] === cand.in.split(" ")[0],
    };
    if (mode === "takes") {
      row.content = round(contentDiff(A, ref, B, cand), 2);
      const retimed = Math.abs(row.durDelta) >= frameSec * 0.9;
      const shifted = Math.abs(row.startDelta) >= frameSec * 0.9;
      const changed = row.content > 1.2;
      row.status = changed && retimed ? "changed + retimed" : changed ? "changed" : retimed ? "retimed" : shifted ? "shifted" : "same";
      row.score = changed ? 0 : 1;
    } else {
      row.layout = round(layoutScore(A, ref, B, cand));
      row.motion = round(motionScore(ref, cand));
      row.color = round(colorScore(ref.palette, cand.palette));
      row.timing = round(Math.max(0, 1 - Math.abs(row.durDelta) / Math.max(0.1, ref.duration * 0.4)));
      row.score = round(0.35 * row.layout + 0.25 * row.motion + 0.15 * row.color + 0.25 * row.timing);
      row.status = unchanged ? "unchanged" : row.score >= threshold ? "ok" : "check";
    }
    if (unchanged && mode !== "takes") row.prevScore = before.score;
    state.scenes[ref.index] = { thumb: th, candStart: cand.start, score: row.score };
    const needsLook = mode === "takes" ? /changed/.test(row.status) : row.status === "check";
    if ((needsLook || (all && row.status !== "unchanged")) && !unchanged) {
      const rt = POS.slice(1, 5).map((p) => ref.start + p * ref.duration);
      const ct = POS.slice(1, 5).map((p) => cand.start + p * cand.duration);
      const out = path.join(outDir, `p${String(ref.index).padStart(2, "0")}.jpg`);
      if (pairSheet(A.file, rt, B.file, ct, out, { fps, refDuration: A.info.duration, candDuration: B.info.duration, tmp, labels })) row.image = rel(out);
    }
    rows.push(row);
  }
  rmDir(tmp);
  if (stateFile) writeJsonSync(stateFile, state);

  const scored = rows.filter((r) => r.ref && r.cand);
  const totalDur = scored.reduce((s, r) => s + r.ref.duration, 0) || 1;
  const overall = mode === "takes" ? null : round(scored.reduce((s, r) => s + r.score * r.ref.duration, 0) / totalDur);
  const md = mode === "takes" ? takesMd(rows, A, B, labels, sceneName) : matchMd(rows, A, B, overall, threshold, labels);
  fs.writeFileSync(path.join(outDir, mode === "takes" ? "VDIFF.md" : "MATCH.md"), md);
  writeJsonSync(
    path.join(outDir, mode === "takes" ? "vdiff.json" : "match.json"),
    rows.map((r) => ({ ...r, ref: r.ref && pick(r.ref), cand: r.cand && pick(r.cand) })),
  );
  return { rows, overall };
}

const pick = (s) => ({ index: s.index, start: s.start, duration: s.duration, in: s.in, motion: s.motionLabel });
const T = (t) => fmtTime(t);

function matchMd(rows, A, B, overall, threshold, labels) {
  const [la, lb] = labels;
  const look = rows.filter((r) => r.status === "check").sort((x, y) => x.score - y.score);
  const out = [`# Match: ${lb} vs ${la}`, ""];
  out.push(`Overall **${overall}** (1 = same). ${A.scenes.length} shots in the reference, ${B.scenes.length} in yours, threshold ${threshold}.`);
  out.push(`Length: reference ${A.info.duration.toFixed(2)}s, yours ${B.info.duration.toFixed(2)}s.`);
  out.push("");
  out.push("Scores per shot: **layout** (where things sit, light/dark structure), **motion** (how much and when it moves), **color** (palette), **timing** (shot length). For a remix with new content, layout can be low and still fine; timing and motion should stay high.");
  out.push("");
  if (look.length) {
    out.push("## Look at these first");
    for (const r of look)
      out.push(`- Shot ${r.ref.index} (${T(r.ref.start)}, yours at ${T(r.cand.start)}): score ${r.score} — ${weakest(r)}${r.image ? ` — \`${r.image}\` (top: reference, bottom: yours)` : ""}`);
    out.push("");
  }
  const miss = rows.filter((r) => r.status === "missing");
  const extra = rows.filter((r) => r.status === "extra");
  if (miss.length) out.push(`Missing in yours: ${miss.map((r) => `shot ${r.ref.index} at ${T(r.ref.start)} (${r.ref.duration.toFixed(2)}s)`).join("; ")}`);
  if (extra.length) out.push(`Extra in yours: ${extra.map((r) => `${T(r.cand.start)} (${r.cand.duration.toFixed(2)}s)`).join("; ")}`);
  if (miss.length || extra.length) out.push("");
  out.push("## All shots");
  out.push("| ref # | ref at | yours at | Δstart | Δlength | layout | motion | color | timing | score | status |");
  out.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const r of rows) {
    if (!r.ref || !r.cand) {
      out.push(`| ${r.ref?.index ?? "–"} | ${r.ref ? T(r.ref.start) : "–"} | ${r.cand ? T(r.cand.start) : "–"} |  |  |  |  |  |  |  | ${r.status} |`);
      continue;
    }
    const sign = (x) => `${x > 0 ? "+" : ""}${x.toFixed(2)}s`;
    out.push(
      `| ${r.ref.index} | ${T(r.ref.start)} | ${T(r.cand.start)} | ${sign(r.startDelta)} | ${sign(r.durDelta)} | ${r.layout} | ${r.motion} | ${r.color} | ${r.timing} | ${r.score} | ${r.status}${r.status === "unchanged" ? ` (was ${r.prevScore})` : ""} |`,
    );
  }
  out.push("");
  out.push("“unchanged” = this shot looks the same as at the last check, so no new image was made. Re-run after each render; only shots that changed or still fail produce images.");
  return out.join("\n") + "\n";
}

function weakest(r) {
  const parts = [
    ["layout", r.layout, "composition differs"],
    ["motion", r.motion, "movement differs (amount or timing)"],
    ["color", r.color, "palette differs"],
    ["timing", r.timing, `shot is ${r.durDelta > 0 ? "longer" : "shorter"} by ${Math.abs(r.durDelta).toFixed(2)}s`],
  ].sort((a, b) => a[1] - b[1]);
  const w = parts.filter((p) => p[1] < 0.7).map((p) => `${p[2]} (${p[0]} ${p[1]})`);
  return w.length ? w.join("; ") : `lowest: ${parts[0][0]} ${parts[0][1]}`;
}

function takesMd(rows, A, B, labels, sceneName) {
  const [la, lb] = labels;
  const changed = rows.filter((r) => !["same", "shifted"].includes(r.status));
  const out = [`# What changed: ${la} → ${lb}`, ""];
  out.push(`${la} ${A.info.duration.toFixed(2)}s, ${lb} ${B.info.duration.toFixed(2)}s. ${changed.length} of ${rows.length} shots changed; images only for those.`);
  out.push("");
  if (!changed.length) out.push("Nothing visible changed.");
  for (const r of changed) {
    const s = r.cand ?? r.ref;
    const where = sceneName?.(s.start + s.duration / 2);
    const head = r.ref && r.cand ? `${T(r.ref.start)} → ${T(r.cand.start)}` : T(s.start);
    const detail =
      r.status === "added" ? "new shot" : r.status === "removed" ? "shot removed" : [r.status.includes("changed") ? `picture changed (diff ${r.content})` : null, r.status.includes("retimed") ? `length ${r.durDelta > 0 ? "+" : ""}${r.durDelta.toFixed(2)}s` : null].filter(Boolean).join(", ");
    out.push(`- Shot at ${head} (${s.duration.toFixed(2)}s)${where ? ` — ${where}` : ""}: ${detail}${r.image ? ` — \`${r.image}\` (top: ${la}, bottom: ${lb})` : ""}`);
  }
  const shifted = rows.filter((r) => r.status === "shifted");
  if (shifted.length) out.push("", `Shifted in time only (no other change): ${shifted.length} shot${shifted.length === 1 ? "" : "s"}, by ${shifted[0].startDelta > 0 ? "+" : ""}${shifted[0].startDelta.toFixed(2)}s first.`);
  return out.join("\n") + "\n";
}
