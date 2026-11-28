import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { BRAND } from "./brand.js";
import { compileIgnore } from "./ignore.js";
import { readJsonSync, writeJsonSync, sha256File } from "./util.js";

// Never versioned, whatever the engine: dependencies, VCS data, our own store, secrets.
export const BASE_IGNORE = [
  "node_modules/",
  ".git/",
  `${BRAND.dir}/`,
  ".wrangler/",
  ".DS_Store",
  "Thumbs.db",
  "desktop.ini",
  "*.log",
  "*.tmp",
  ".env",
  ".env.*",
  ".dev.vars",
  "*.pem",
  "*.key",
];

export function readUserIgnore(root) {
  try {
    return fs.readFileSync(path.join(root, BRAND.ignoreFile), "utf8").split(/\r?\n/);
  } catch {
    return [];
  }
}

export function ignoreFor(root, adapter) {
  return compileIgnore([...BASE_IGNORE, ...(adapter.ignore ?? []), ...readUserIgnore(root)]);
}

// Hash every tracked file. Unchanged files (same mtime and size) reuse the cached hash.
export async function scan(repo, adapter) {
  const isIgnored = ignoreFor(repo.root, adapter);
  const cacheFile = repo.p("index.json");
  const cache = readJsonSync(cacheFile, {});
  const nextCache = {};
  const files = {};

  async function walk(abs, rel) {
    let entries;
    try {
      entries = await fsp.readdir(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      const a = path.join(abs, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        if (!isIgnored(r, true)) await walk(a, r);
        continue;
      }
      if (!ent.isFile() || isIgnored(r, false)) continue;
      const st = await fsp.stat(a);
      const hit = cache[r];
      const h = hit && hit.m === st.mtimeMs && hit.s === st.size ? hit.h : await sha256File(a);
      nextCache[r] = { m: st.mtimeMs, s: st.size, h };
      files[r] = { h, s: st.size };
    }
  }

  await walk(repo.root, "");
  writeJsonSync(cacheFile, nextCache);
  return Object.fromEntries(Object.keys(files).sort().map((k) => [k, files[k]]));
}

export async function storeFiles(repo, files) {
  for (const [rel, f] of Object.entries(files)) {
    if (!repo.hasObj(f.h)) await repo.putFile(path.join(repo.root, ...rel.split("/")), f.h);
  }
}

export function diffManifests(a = {}, b = {}) {
  const added = [];
  const removed = [];
  const changed = [];
  for (const k of Object.keys(b)) {
    if (!(k in a)) added.push(k);
    else if (a[k].h !== b[k].h) changed.push(k);
  }
  for (const k of Object.keys(a)) if (!(k in b)) removed.push(k);
  return { added, removed, changed, total: added.length + removed.length + changed.length };
}

export function manifestBytes(files) {
  return Object.values(files).reduce((n, f) => n + f.s, 0);
}
