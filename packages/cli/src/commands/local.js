import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { BRAND } from "../brand.js";
import { Repo, openRepo, findRoot } from "../store.js";
import { scan, storeFiles, diffManifests, manifestBytes } from "../snapshot.js";
import { ADAPTERS, detectAdapter, getAdapter, findRender } from "../adapters/index.js";
import { probe } from "../media.js";
import { lineDiff, hunks, countOps, looksText } from "../diff.js";
import { c, fail, humanBytes, ago, fmtTime, detectAgent, slugify, sha256File } from "../util.js";

const IGNORE_TEMPLATE = (adapter) => `# Files ${BRAND.name} should not version, one pattern per line (.gitignore syntax).
# Already ignored: node_modules/, .git/, ${BRAND.dir}/, .env files, logs${adapter.ignore?.length ? ", " + adapter.ignore.join(", ") : ""}.
`;

export async function init(args) {
  const root = path.resolve(args.positionals[0] || ".");
  fs.mkdirSync(root, { recursive: true });
  const existing = findRoot(root);
  if (existing === root) fail(`Already a ${BRAND.name} project: ${root}`);
  const adapter = args.values.engine ? getAdapter(args.values.engine) : detectAdapter(root);
  const title = args.values.title || path.basename(root);
  const repo = Repo.create(root, {
    format: 1,
    engine: adapter.id,
    title,
    slug: slugify(args.values.slug || title),
    remote: args.values.remote || null,
    visibility: args.values.public ? "public" : "private",
    head: null,
    project: null,
    forkedFrom: null,
  });
  const ig = path.join(root, BRAND.ignoreFile);
  if (!fs.existsSync(ig)) fs.writeFileSync(ig, IGNORE_TEMPLATE(adapter));
  console.log(`${c.green("✓")} ${BRAND.name} project ready in ${repo.root}`);
  console.log(`  engine  ${c.bold(adapter.label)}${args.values.engine ? "" : c.dim(" (detected)")}`);
  if (adapter.renderHint) console.log(`  render  ${c.dim(adapter.renderHint)}`);
  console.log(`\n  After each render: ${c.cyan(`${BRAND.bin} save -m "what changed" --prompt "what you asked for"`)}`);
  return repo;
}

function readPrompt(values) {
  if (values["prompt-file"]) return fs.readFileSync(values["prompt-file"], "utf8").trim();
  return values.prompt?.trim() || null;
}

export async function save(args) {
  const repo = openRepo();
  const cfg = repo.config;
  const adapter = getAdapter(cfg.engine);
  const parent = cfg.head != null ? repo.version(cfg.head) : null;
  const amend = Boolean(args.values.amend);
  if (amend && !parent) fail("Nothing to amend yet.");
  if (amend && parent.remote) fail(`v${parent.n} is already pushed; save a new version instead.`);
  const base = amend ? (parent.parent != null ? repo.version(parent.parent) : null) : parent;

  const files = await scan(repo, adapter);
  if (!Object.keys(files).length) fail("No files to version here (everything is ignored or the folder is empty).");
  await storeFiles(repo, files);

  // The render: explicit path, or the newest video in the engine's render folders.
  let render = null;
  if (!args.values["no-render"]) {
    let file = args.values.render ? path.resolve(args.values.render) : findRender(repo.root, adapter)?.path;
    if (args.values.render && !fs.existsSync(file)) fail(`Render not found: ${args.values.render}`);
    if (file) {
      const h = await sha256File(file);
      const stale = !args.values.render && base?.render?.h === h;
      if (!stale) {
        await repo.putFile(file, h);
        const info = probe(file);
        render = { h, s: fs.statSync(file).size, path: path.relative(repo.root, file).split(path.sep).join("/"), ...info };
      }
    }
  }

  const d = diffManifests(base?.files, files);
  if (!amend && base && d.total === 0 && !render) {
    console.log(`Nothing changed since v${base.n}. ${c.dim("(Render first, or pass --render <file>.)")}`);
    return null;
  }

  const timeline = adapter.timeline?.((rel) => {
    try {
      return fs.readFileSync(path.join(repo.root, ...rel.split("/")), "utf8");
    } catch {
      return null;
    }
  }) ?? [];

  const v = {
    n: amend ? parent.n : repo.nextNumber(),
    parent: base ? base.n : null,
    message: args.values.message || (amend ? parent.message : null) || (base ? `v${repo.nextNumber()}` : "First version"),
    prompt: readPrompt(args.values) ?? (amend ? parent.prompt : null),
    agent: args.values.agent || detectAgent(),
    engine: adapter.id,
    createdAt: new Date().toISOString(),
    files,
    render: render ?? (amend ? parent.render : null),
    poster: null,
    preview: null,
    timeline,
    resolves: (args.values.resolves || "").split(",").map((s) => s.trim()).filter(Boolean),
    starred: Boolean(args.values.star),
    remote: null,
  };
  if (amend && parent.resolves?.length) v.resolves = [...new Set([...parent.resolves, ...v.resolves])];
  repo.writeVersion(v);
  cfg.head = v.n;
  repo.saveConfig();

  const parts = [`${d.total} file${d.total === 1 ? "" : "s"} changed`];
  if (v.render) parts.push(`render ${v.render.duration ? v.render.duration.toFixed(1) + "s" : ""} ${v.render.width ? `${v.render.width}×${v.render.height}` : ""}`.trim());
  else parts.push(c.yellow("no new render"));
  console.log(`${c.green("✓")} ${amend ? "Amended" : "Saved"} ${c.bold("v" + v.n)}  ${c.dim(parts.join(" · "))}`);
  if (!v.render && adapter.renderHint) console.log(c.dim(`  Render with \`${adapter.renderHint}\`, then \`${BRAND.bin} save --amend\`.`));
  if (v.resolves.length) console.log(c.dim(`  Resolves ${v.resolves.join(", ")} on push.`));
  return v;
}

export async function log(args) {
  const repo = openRepo();
  const all = repo.versions().reverse();
  if (args.values.json) return console.log(JSON.stringify(all.map(({ files, timeline, ...v }) => ({ ...v, fileCount: Object.keys(files).length })), null, 2));
  if (!all.length) return console.log(`No versions yet. Run \`${BRAND.bin} save\` after your first render.`);
  for (const v of all) {
    const head = v.n === repo.config.head ? c.green(" ← HEAD") : "";
    const render = v.render ? c.cyan(`▶ ${v.render.duration ? v.render.duration.toFixed(1) + "s" : "render"}`) : c.dim("no render");
    const pushed = v.remote ? c.dim(" pushed") : c.yellow(" local");
    console.log(`${c.bold(("v" + v.n).padEnd(5))} ${c.dim(ago(v.createdAt).padEnd(9))} ${v.agent.padEnd(11)} ${render}${pushed}${head}`);
    console.log(`      ${v.message}`);
    if (v.prompt) console.log(c.dim(`      “${v.prompt.length > 110 ? v.prompt.slice(0, 107) + "…" : v.prompt}”`));
  }
}

export async function status() {
  const repo = openRepo();
  const cfg = repo.config;
  const adapter = getAdapter(cfg.engine);
  const head = cfg.head != null ? repo.version(cfg.head) : null;
  const files = await scan(repo, adapter);
  const d = diffManifests(head?.files, files);
  console.log(`${c.bold(cfg.title)} ${c.dim(`· ${adapter.label} · ${head ? "HEAD v" + head.n : "no versions yet"}`)}`);
  if (cfg.project) console.log(c.dim(`  remote ${cfg.project.remote}/${cfg.project.handle}/${cfg.project.slug}`));
  if (!d.total) console.log("  Source unchanged since HEAD.");
  for (const f of d.added) console.log(`  ${c.green("+ " + f)}`);
  for (const f of d.changed) console.log(`  ${c.yellow("~ " + f)}`);
  for (const f of d.removed) console.log(`  ${c.red("- " + f)}`);
  const r = findRender(repo.root, adapter);
  if (r) {
    const h = await sha256File(r.path);
    const isNew = head?.render?.h !== h;
    console.log(`  render ${path.relative(repo.root, r.path)} ${isNew ? c.green("(new, will attach on save)") : c.dim("(already on HEAD)")}`);
  } else console.log(c.dim("  no render found yet"));
  const unpushed = repo.versions().filter((v) => !v.remote).length;
  if (unpushed) console.log(c.yellow(`  ${unpushed} version${unpushed === 1 ? "" : "s"} not pushed`));
}

function readWorking(repo, rel) {
  try {
    return fs.readFileSync(path.join(repo.root, ...rel.split("/")));
  } catch {
    return null;
  }
}

export async function diff(args) {
  const repo = openRepo();
  const adapter = getAdapter(repo.config.engine);
  const [ra, rb] = args.positionals;
  const a = repo.resolveRef(ra ?? "HEAD");
  let bFiles;
  let bLabel;
  let readB;
  if (rb) {
    const b = repo.resolveRef(rb);
    bFiles = b.files;
    bLabel = `v${b.n}`;
    readB = (rel) => (b.files[rel] ? repo.readObj(b.files[rel].h) : null);
    if (a.render || b.render) {
      const da = a.render?.duration;
      const db = b.render?.duration;
      console.log(c.dim(`render: ${da ? da.toFixed(2) + "s" : "none"} → ${db ? db.toFixed(2) + "s" : "none"}`));
    }
    if (b.prompt) console.log(c.dim(`prompt (v${b.n}): ${b.prompt}`));
  } else {
    bFiles = await scan(repo, adapter);
    bLabel = "working tree";
    readB = (rel) => readWorking(repo, rel);
  }
  const d = diffManifests(a.files, bFiles);
  console.log(`${c.bold(`v${a.n} → ${bLabel}`)}  ${d.total} file${d.total === 1 ? "" : "s"} changed`);
  const showPatch = Boolean(args.values.patch);
  for (const f of [...d.changed, ...d.added, ...d.removed]) {
    const before = a.files[f] ? repo.readObj(a.files[f].h) : null;
    const after = bFiles[f] ? readB(f) : null;
    const mark = !before ? c.green("+") : !after ? c.red("-") : c.yellow("~");
    if ((before && !looksText(before)) || (after && !looksText(after))) {
      console.log(`${mark} ${f} ${c.dim(`(binary ${humanBytes(before?.length)} → ${humanBytes(after?.length)})`)}`);
      continue;
    }
    const ops = lineDiff(before?.toString("utf8") ?? "", after?.toString("utf8") ?? "");
    if (!ops) {
      console.log(`${mark} ${f} ${c.dim("(too large to diff)")}`);
      continue;
    }
    const n = countOps(ops);
    console.log(`${mark} ${f} ${c.green("+" + n.add)} ${c.red("-" + n.del)}`);
    if (showPatch)
      for (const line of hunks(ops))
        console.log(line.startsWith("@@") ? c.cyan(line) : line[0] === "+" ? c.green(line) : line[0] === "-" ? c.red(line) : c.dim(line));
  }
  if (!showPatch && d.total) console.log(c.dim(`\nAdd --patch for line-by-line changes.`));
}

export async function checkout(args) {
  const repo = openRepo();
  const adapter = getAdapter(repo.config.engine);
  const target = repo.resolveRef(args.positionals[0]);
  const head = repo.config.head != null ? repo.version(repo.config.head) : null;
  const working = await scan(repo, adapter);
  const dirty = diffManifests(head?.files, working);
  if (dirty.total && !args.values.force)
    fail(`You have ${dirty.total} unsaved change${dirty.total === 1 ? "" : "s"}. Save them first, or pass --force to discard.`);
  for (const [rel, f] of Object.entries(target.files)) {
    if (working[rel]?.h === f.h) continue;
    if (!repo.hasObj(f.h)) fail(`Missing object for ${rel}; this version was not saved on this machine.`);
    const dest = path.join(repo.root, ...rel.split("/"));
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.copyFile(repo.objPath(f.h), dest);
  }
  // Remove files that HEAD tracked but the target doesn't. Untracked files are left alone.
  for (const rel of Object.keys(head?.files ?? {})) {
    if (!(rel in target.files) && rel in working) await fsp.rm(path.join(repo.root, ...rel.split("/")), { force: true });
  }
  if (args.values.render && target.render && repo.hasObj(target.render.h)) {
    const dest = path.join(repo.root, ...target.render.path.split("/"));
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.copyFile(repo.objPath(target.render.h), dest);
  }
  repo.config.head = target.n;
  repo.saveConfig();
  console.log(`${c.green("✓")} Checked out ${c.bold("v" + target.n)} — ${target.message}`);
  console.log(c.dim(`  The next save will branch from v${target.n}.`));
}

export function engines() {
  for (const a of ADAPTERS) console.log(`${c.bold(a.id.padEnd(12))} ${a.label}${a.renderHint ? c.dim("  " + a.renderHint) : ""}`);
}

export { manifestBytes };
