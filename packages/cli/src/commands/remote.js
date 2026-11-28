import fs from "node:fs";
import path from "node:path";
import { BRAND } from "../brand.js";
import { openRepo } from "../store.js";
import { getAdapter } from "../adapters/index.js";
import { hasFfmpeg, makePoster, makePreview, makeMarkedFrame } from "../media.js";
import { api, remoteFor, tokenFor, needToken, readCreds, writeCreds, uploadBlob, download } from "../remote.js";
import { c, fail, fmtTime, ago, openBrowser, parseTarget, humanBytes, sha256File } from "../util.js";
import { init, save } from "./local.js";

const MIME = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".ts": "text/plain; charset=utf-8",
  ".tsx": "text/plain; charset=utf-8", ".jsx": "text/plain; charset=utf-8", ".json": "application/json",
  ".md": "text/markdown; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".mp3": "audio/mpeg", ".wav": "audio/wav",
  ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf",
};
const mimeOf = (p) => MIME[path.extname(p).toLowerCase()] || "application/octet-stream";

// ── login ────────────────────────────────────────────────────────────────────
export async function login(args) {
  const remote = remoteFor(null, args.values.remote);
  const creds = readCreds();
  if (args.values.token) {
    const me = await api(remote, "GET", "/api/me", { token: args.values.token });
    creds.remotes[remote] = { token: args.values.token, handle: me.user.handle };
    creds.defaultRemote = remote;
    writeCreds(creds);
    return console.log(`${c.green("✓")} Logged in to ${remote} as @${me.user.handle}`);
  }
  const start = await api(remote, "POST", "/api/cli/device", { json: { label: `${BRAND.bin} CLI on ${process.platform}` } });
  console.log(`Open ${c.cyan(start.verifyUrl)}`);
  console.log(`and confirm the code ${c.bold(start.userCode)}`);
  if (!args.values["no-browser"]) openBrowser(start.verifyUrl);
  const deadline = Date.now() + start.expiresIn * 1000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, (start.interval || 2) * 1000));
    const poll = await api(remote, "GET", `/api/cli/device/${start.deviceCode}`);
    if (poll.status === "approved") {
      creds.remotes[remote] = { token: poll.token, handle: poll.user.handle };
      creds.defaultRemote = remote;
      writeCreds(creds);
      return console.log(`${c.green("✓")} Logged in to ${remote} as @${poll.user.handle}`);
    }
    if (poll.status === "expired") break;
  }
  fail("The login code expired. Run login again.");
}

export async function logout(args) {
  const remote = remoteFor(null, args.values.remote);
  const creds = readCreds();
  delete creds.remotes[remote];
  writeCreds(creds);
  console.log(`Logged out of ${remote}.`);
}

export async function whoami(args) {
  const remote = remoteFor(null, args.values.remote);
  const me = await api(remote, "GET", "/api/me", { token: needToken(remote) });
  const u = me.usage;
  console.log(`@${me.user.handle} on ${remote} · ${me.plan.label} plan`);
  if (u) console.log(c.dim(`  storage ${humanBytes(u.bytes)} of ${u.limit ? humanBytes(u.limit) : "unlimited"}`));
}

// ── push ─────────────────────────────────────────────────────────────────────
async function derive(repo, v) {
  if (!v.render || !hasFfmpeg() || !repo.hasObj(v.render.h)) return false;
  let changed = false;
  const src = repo.objPath(v.render.h);
  if (!v.poster) {
    const out = repo.p("derived", `${v.render.h}-poster.jpg`);
    if (!fs.existsSync(out)) makePoster(src, out, (v.render.duration || 1) * 0.3);
    const h = await sha256File(out);
    await repo.putFile(out, h);
    v.poster = { h, s: fs.statSync(out).size };
    changed = true;
  }
  if (!v.preview) {
    const out = repo.p("derived", `${v.render.h}-preview.mp4`);
    if (!fs.existsSync(out)) {
      process.stdout.write(c.dim(`  making a 540p preview of v${v.n}…\n`));
      makePreview(src, out);
    }
    const h = await sha256File(out);
    await repo.putFile(out, h);
    v.preview = { h, s: fs.statSync(out).size };
    changed = true;
  }
  return changed;
}

export async function ensureProject(repo, remote, token, visibility, link = false) {
  const cfg = repo.config;
  if (cfg.project && cfg.project.remote === remote) return cfg.project;
  const res = await api(remote, "POST", "/api/projects", {
    token,
    json: { slug: cfg.slug, title: cfg.title, engine: cfg.engine, visibility: visibility || cfg.visibility || "private", forkedFrom: cfg.forkedFrom, link },
  });
  cfg.project = { id: res.project.id, handle: res.project.handle, slug: res.project.slug, remote };
  cfg.remote = remote;
  repo.saveConfig();
  if (res.created === false) console.log(c.dim(`  linked to your existing project ${res.project.handle}/${res.project.slug}`));
  return cfg.project;
}

export async function push(args) {
  const repo = openRepo();
  const remote = remoteFor(repo, args.values.remote);
  const token = needToken(remote);
  const visibility = args.values.private ? "private" : args.values.public ? "public" : null;
  const project = await ensureProject(repo, remote, token, visibility, Boolean(args.values.link));
  if (visibility) {
    await api(remote, "PATCH", `/api/projects/${project.id}`, { token, json: { visibility } });
    repo.config.visibility = visibility;
    repo.saveConfig();
  }
  const pending = repo.versions().filter((v) => v.remote?.projectId !== project.id);
  const url = `${remote}/${project.handle}/${project.slug}`;
  if (!pending.length) {
    console.log(`Everything is pushed. ${c.cyan(url)}`);
    return visibilityNote(remote, token, project);
  }

  for (const v of pending) {
    if (await derive(repo, v)) repo.writeVersion(v);
    const blobs = new Map();
    for (const [rel, f] of Object.entries(v.files)) if (!blobs.has(f.h)) blobs.set(f.h, { size: f.s, type: mimeOf(rel), label: rel });
    if (v.render) blobs.set(v.render.h, { size: v.render.s, type: mimeOf(v.render.path), label: `render ${path.basename(v.render.path)}` });
    if (v.poster) blobs.set(v.poster.h, { size: v.poster.s, type: "image/jpeg", label: "poster" });
    if (v.preview) blobs.set(v.preview.h, { size: v.preview.s, type: "video/mp4", label: "preview" });

    const { missing } = await api(remote, "POST", `/api/projects/${project.id}/blobs/missing`, { token, json: { hashes: [...blobs.keys()] } });
    const total = missing.reduce((n, h) => n + blobs.get(h).size, 0);
    console.log(`${c.bold("v" + v.n)} ${v.message} ${c.dim(`· uploading ${missing.length} of ${blobs.size} objects (${humanBytes(total)})`)}`);
    for (const h of missing) {
      const b = blobs.get(h);
      if (!repo.hasObj(h)) fail(`Object ${h.slice(0, 12)} (${b.label}) is missing locally.`);
      await uploadBlob(remote, token, { hash: h, size: b.size, file: repo.objPath(h), contentType: b.type, label: b.label });
    }
    const res = await api(remote, "POST", `/api/projects/${project.id}/versions`, {
      token,
      json: {
        number: v.n,
        parent: v.parent,
        message: v.message,
        prompt: v.prompt,
        agent: v.agent,
        engine: v.engine,
        createdAt: v.createdAt,
        files: v.files,
        render: v.render,
        poster: v.poster,
        preview: v.preview,
        timeline: v.timeline,
        resolves: v.resolves,
        starred: v.starred,
      },
    });
    v.remote = { projectId: project.id, versionId: res.version.id, pushedAt: new Date().toISOString() };
    repo.writeVersion(v);
    if (res.pruned?.length) console.log(c.dim(`  free plan: kept previews only for ${res.pruned.map((n) => "v" + n).join(", ")}`));
    if (res.resolved?.length) console.log(c.dim(`  resolved ${res.resolved.length} comment${res.resolved.length === 1 ? "" : "s"}`));
  }
  console.log(`${c.green("✓")} Pushed. ${c.cyan(url)}`);
  await visibilityNote(remote, token, project);
}

// Say who can see the project, since everything starts private.
async function visibilityNote(remote, token, project) {
  try {
    const { project: p } = await api(remote, "GET", `/api/p/${project.handle}/${project.slug}`, { token });
    if (p.visibility === "private") console.log(c.dim(`  private: only you can see it. To share it: ${BRAND.bin} push --public (or the Make public button on the page)`));
    else console.log(c.dim(`  public: anyone with the link can watch, fork and remix it. ${BRAND.bin} push --private hides it again`));
  } catch {}
}

// ── feedback ─────────────────────────────────────────────────────────────────
async function renderFileFor(repo, remote, token, cm) {
  const local = repo.versions().find((v) => v.remote?.versionId === cm.versionId);
  if (local?.render && repo.hasObj(local.render.h)) return repo.objPath(local.render.h);
  const cached = repo.p("feedback", `${cm.versionId}.mp4`);
  if (fs.existsSync(cached)) return cached;
  try {
    await download(remote, token, `/media/${cm.versionId}/best`, cached);
    return cached;
  } catch {
    return null;
  }
}

export async function feedback(args) {
  const repo = openRepo();
  const remote = remoteFor(repo, args.values.remote);
  const token = needToken(remote);
  const project = repo.config.project;
  if (!project) fail(`Push first (\`${BRAND.bin} push\`), then reviewers can comment on the web page.`);
  const status = args.values.all ? "all" : "open";
  const data = await api(remote, "GET", `/api/projects/${project.id}/feedback?status=${status}`, { token });
  const adapter = getAdapter(repo.config.engine);
  const comments = data.comments;

  const frames = !args.values["no-frames"] && hasFfmpeg();
  for (const cm of comments) {
    if (!cm.where) {
      const local = repo.versions().find((v) => v.remote?.versionId === cm.versionId);
      cm.where = adapter.locate?.(local?.timeline ?? cm.timeline ?? [], cm.t, local?.render?.fps ?? cm.fps) ?? null;
    }
    delete cm.timeline;
    if (frames) {
      const file = await renderFileFor(repo, remote, token, cm);
      if (file) {
        const out = repo.p("feedback", `${cm.id}.jpg`);
        try {
          makeMarkedFrame(file, out, cm.t, cm.x, cm.y);
          cm.frame = path.relative(process.cwd(), out).split(path.sep).join("/");
        } catch {
          /* still useful without the still */
        }
      }
    }
  }

  if (args.values.json) return console.log(JSON.stringify({ project: data.project, comments }, null, 2));
  const url = `${remote}/${project.handle}/${project.slug}`;
  if (!comments.length) return console.log(`No ${status === "open" ? "open " : ""}feedback on ${url}.`);
  console.log(`# ${status === "open" ? "Open feedback" : "Feedback"} on ${project.handle}/${project.slug} (${comments.length})\n`);
  for (const cm of comments) {
    const w = cm.where;
    const where = w?.file ? ` — ${w.file} @ ${w.local.toFixed(2)}s (scene ${w.scene})` : w?.frame != null ? ` — frame ${w.frame}` : "";
    const region = cm.x != null ? ` — region x ${cm.x.toFixed(2)} y ${cm.y.toFixed(2)}` : "";
    console.log(`- [${cm.id}] v${cm.versionNumber} @ ${fmtTime(cm.t)}${where}${region}${cm.status === "resolved" ? " (resolved)" : ""}`);
    console.log(`  "${cm.body.replace(/\n/g, "\n   ")}"`);
    console.log(c.dim(`  — @${cm.author.handle}, ${ago(cm.createdAt)}${cm.frame ? ` · frame: ${cm.frame}` : ""}`));
  }
  const ids = comments.filter((x) => x.status === "open").map((x) => x.id);
  if (ids.length)
    console.log(`\nFix these, render, then:\n  ${BRAND.bin} save -m "..." --resolves ${ids.join(",")} && ${BRAND.bin} push`);
}

export async function resolve(args) {
  const repo = openRepo();
  const remote = remoteFor(repo, args.values.remote);
  const token = needToken(remote);
  const ids = args.positionals.join(",").split(",").map((s) => s.trim()).filter(Boolean);
  if (!ids.length) fail(`Name the comment ids: ${BRAND.bin} resolve c_abc,c_def`);
  for (const id of ids) await api(remote, "PATCH", `/api/comments/${id}`, { token, json: { status: args.values.reopen ? "open" : "resolved" } });
  console.log(`${c.green("✓")} ${args.values.reopen ? "Reopened" : "Resolved"} ${ids.join(", ")}`);
}

// ── fork / remix ─────────────────────────────────────────────────────────────
async function fetchVersion(remote, token, target) {
  const p = await api(remote, "GET", `/api/p/${target.handle}/${target.slug}`, { token });
  const n = target.number ?? p.project.headNumber;
  if (n == null) fail(`${target.handle}/${target.slug} has no versions yet.`);
  const v = await api(remote, "GET", `/api/p/${target.handle}/${target.slug}/versions/${n}`, { token });
  return { project: p.project, version: v.version, files: v.files };
}

async function downloadTree(remote, token, versionId, files, destRoot) {
  const byHash = new Map();
  const entries = Object.entries(files);
  let i = 0;
  for (const [rel, f] of entries) {
    i++;
    const dest = path.join(destRoot, ...rel.split("/"));
    if (byHash.has(f.h)) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(byHash.get(f.h), dest);
      continue;
    }
    if (process.stdout.isTTY) process.stdout.write(`\r  downloading ${i}/${entries.length} files   `);
    await download(remote, token, `/api/v/${versionId}/blob/${f.h}`, dest);
    byHash.set(f.h, dest);
  }
  if (process.stdout.isTTY) process.stdout.write("\n");
}

function emptyDir(dir) {
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) fail(`${dir} already exists and isn't empty.`);
  fs.mkdirSync(dir, { recursive: true });
}

export async function fork(args) {
  const target = parseTarget(args.positionals[0]);
  const remote = remoteFor(null, args.values.remote || target.host);
  const token = tokenFor(remote);
  const { project, version, files } = await fetchVersion(remote, token, target);
  const dir = path.resolve(args.positionals[1] || project.slug);
  emptyDir(dir);
  console.log(`Forking ${c.bold(`${project.handle}/${project.slug}`)} v${version.number} into ${dir}`);
  await downloadTree(remote, token, version.id, files, dir);
  if (args.values["with-render"] && version.render) {
    const p = version.render.path || `renders/${project.slug}.mp4`;
    await download(remote, token, `/media/${version.id}/render`, path.join(dir, ...p.split("/")));
  }
  await init({ positionals: [dir], values: { engine: version.engine, title: project.title, slug: project.slug, remote } });
  const rel = path.relative(process.cwd(), dir) || ".";
  process.chdir(dir);
  const repo = openRepo();
  repo.config.forkedFrom = { handle: project.handle, slug: project.slug, number: version.number, kind: "fork" };
  repo.saveConfig();
  const v1 = await save({ positionals: [], values: { message: `Forked from @${project.handle}/${project.slug} v${version.number}`, "no-render": !args.values["with-render"], prompt: version.prompt || undefined } });
  // Without --with-render, point at the original's render, poster and preview by hash: the server
  // already has them for the forked-from version, so nothing is downloaded or uploaded.
  if (v1 && !v1.render && version.render?.hash) {
    const r = version.render;
    v1.render = { h: r.hash, s: r.bytes ?? 0, path: r.path ?? `renders/${project.slug}.mp4`, duration: r.duration, width: r.width, height: r.height, fps: r.fps, remoteOnly: true };
    if (version.posterHash) v1.poster = { h: version.posterHash, s: 0 };
    if (version.previewHash) v1.preview = { h: version.previewHash, s: 0 };
    repo.writeVersion(v1);
  }
  console.log(`\n  cd ${rel} and keep going. \`${BRAND.bin} push\` publishes your fork.`);
}

export async function remix(args) {
  const target = parseTarget(args.positionals[0]);
  const remote = remoteFor(null, args.values.remote || target.host);
  const token = tokenFor(remote);
  const { project, version, files } = await fetchVersion(remote, token, target);
  const dir = path.resolve(args.positionals[1] || `${project.slug}-remix`);
  emptyDir(dir);
  const ref = path.join(dir, "reference");
  console.log(`Remixing the style of ${c.bold(`${project.handle}/${project.slug}`)} v${version.number}`);
  const kind = version.render && !version.renderPruned ? "render" : "preview";
  const refVideo = path.join(ref, `${project.slug}.mp4`);
  try {
    await download(remote, token, `/media/${version.id}/${kind}`, refVideo);
  } catch {
    console.log(c.yellow("  no video to download for that version"));
  }
  await downloadTree(remote, token, version.id, files, path.join(ref, "source"));
  const engine = args.values.engine || version.engine;
  await init({ positionals: [dir], values: { engine, title: args.values.title || `${project.title} remix`, remote } });
  fs.appendFileSync(path.join(dir, BRAND.ignoreFile), "reference/\n");
  process.chdir(dir);
  const repo = openRepo();
  repo.config.forkedFrom = { handle: project.handle, slug: project.slug, number: version.number, kind: "remix" };
  repo.saveConfig();
  const pageUrl = `${remote}/${project.handle}/${project.slug}/v/${version.number}`;
  const timeline = (version.timeline || []).map((s) => `| ${fmtTime(s.start)} | ${s.duration.toFixed(2)}s | ${s.id} | ${s.file ?? ""} |`).join("\n");
  fs.writeFileSync(
    path.join(dir, "REMIX.md"),
    `# Remix brief

Make a new video in the style of **${project.title}** (${pageUrl}), about your own subject.

- Reference video: \`reference/${project.slug}.mp4\`${version.render?.duration ? ` (${version.render.duration.toFixed(1)} s, ${version.render.width}×${version.render.height})` : ""}
- Reference source (${version.engine}): \`reference/source/\` — read it for timing, eases, type and palette; don't copy brand assets.
- The prompt behind the reference: ${version.prompt ? `“${version.prompt}”` : "not recorded"}

## Scene map of the reference
${timeline ? `| at | length | scene | file |\n| --- | --- | --- | --- |\n${timeline}` : "No scene map recorded; watch the reference and write a cue sheet first."}

## Workflow (the retakes-recreate skill runs this)
1. Ask the person for direction: what to keep (pacing, transitions, type, palette, music feel), what to swap (subject, brand, copy, footage), length, aspect and sound.
2. Study the reference: \`reference/watch/WATCH.md\`, \`timeline.png\` and \`overview.jpg\` first, then the shot strips and bursts you need. Fill \`reference/watch/cuesheet.md\`.
3. Show the person the cue sheet for their version and wait for a yes.
4. Build to the measured timings, render, then \`${BRAND.bin} save -m "first pass" --prompt "<their request>"\`.
5. \`${BRAND.bin} match reference/${project.slug}.mp4\`: fix only the shots it flags, re-render, run it again (unchanged shots are skipped).
6. \`${BRAND.bin} push\` and share the link.
`
  );
  const { buildWatchPack } = await import("../video/pack.js");
  const { hasFfmpeg } = await import("../media.js");
  if (fs.existsSync(refVideo) && hasFfmpeg()) {
    try {
      await buildWatchPack({ file: refVideo, label: project.slug }, repo, { out: path.join(ref, "watch") });
      console.log(c.dim("  built a watch pack of the reference in reference/watch/"));
    } catch (e) {
      console.log(c.yellow(`  couldn't build the watch pack (${e.message}); run \`${BRAND.bin} watch ${path.relative(dir, refVideo)}\` later`));
    }
  }
  console.log(`${c.green("✓")} Remix project ready in ${dir}`);
  console.log(`  Read ${c.cyan("REMIX.md")}, build, then \`${BRAND.bin} save\` and \`${BRAND.bin} push\`.`);
}

export async function open(args) {
  const repo = openRepo();
  const p = repo.config.project;
  if (!p) fail(`Not pushed yet. Run \`${BRAND.bin} push\`.`);
  const url = `${p.remote}/${p.handle}/${p.slug}${args.positionals[0] ? `/v/${String(args.positionals[0]).replace(/^v/i, "")}` : ""}`;
  console.log(url);
  openBrowser(url);
}
