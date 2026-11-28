import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { BRAND } from "./brand.js";
import { fail, readJsonSync, writeJsonSync, sha256Buffer } from "./util.js";

export function findRoot(from = process.cwd()) {
  let d = path.resolve(from);
  for (;;) {
    if (fs.existsSync(path.join(d, BRAND.dir, "config.json"))) return d;
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
}

export function openRepo(from) {
  const root = findRoot(from);
  if (!root) fail(`Not a ${BRAND.name} project (no ${BRAND.dir}/ here or above). Run \`${BRAND.bin} init\` first.`);
  return new Repo(root);
}

// Local store layout:
//   .retakes/config.json         project settings, HEAD, link to the remote project
//   .retakes/versions/<n>.json   one file per saved version
//   .retakes/objects/ab/cdef...  content-addressed file copies (sha256)
//   .retakes/index.json          mtime/size → hash cache, so scans stay fast
//   .retakes/derived/            posters and previews made from renders
export class Repo {
  constructor(root) {
    this.root = root;
    this.dir = path.join(root, BRAND.dir);
    this._config = null;
  }

  static create(root, config) {
    const repo = new Repo(root);
    fs.mkdirSync(path.join(repo.dir, "versions"), { recursive: true });
    fs.mkdirSync(path.join(repo.dir, "objects"), { recursive: true });
    repo._config = config;
    repo.saveConfig();
    return repo;
  }

  p(...parts) {
    return path.join(this.dir, ...parts);
  }

  get config() {
    if (!this._config) this._config = readJsonSync(this.p("config.json"), null) ?? fail(`${BRAND.dir}/config.json is unreadable.`);
    return this._config;
  }

  saveConfig() {
    writeJsonSync(this.p("config.json"), this._config);
  }

  versions() {
    const dir = this.p("versions");
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => /^\d+\.json$/.test(f))
      .map((f) => readJsonSync(path.join(dir, f), null))
      .filter(Boolean)
      .sort((a, b) => a.n - b.n);
  }

  version(n) {
    const v = readJsonSync(this.p("versions", `${n}.json`), null);
    if (!v) fail(`No version v${n}. Run \`${BRAND.bin} log\` to list them.`);
    return v;
  }

  resolveRef(ref) {
    if (ref == null || ref === "HEAD" || ref === "head") {
      const h = this.config.head;
      if (h == null) fail("No versions saved yet.");
      return this.version(h);
    }
    const n = Number(String(ref).replace(/^v/i, ""));
    if (!Number.isInteger(n)) fail(`"${ref}" is not a version (use 3 or v3).`);
    return this.version(n);
  }

  nextNumber() {
    const all = this.versions();
    return all.length ? all[all.length - 1].n + 1 : 1;
  }

  writeVersion(v) {
    writeJsonSync(this.p("versions", `${v.n}.json`), v);
  }

  objPath(h) {
    return this.p("objects", h.slice(0, 2), h.slice(2));
  }

  hasObj(h) {
    return fs.existsSync(this.objPath(h));
  }

  async putFile(abs, h) {
    const dest = this.objPath(h);
    if (fs.existsSync(dest)) return;
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    const tmp = `${dest}.${process.pid}.tmp`;
    await fsp.copyFile(abs, tmp);
    await fsp.rename(tmp, dest);
  }

  async putBuffer(buf) {
    const h = sha256Buffer(buf);
    const dest = this.objPath(h);
    if (!fs.existsSync(dest)) {
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.writeFile(dest, buf);
    }
    return h;
  }

  readObj(h) {
    return fs.readFileSync(this.objPath(h));
  }

  // Read a file as it was in a version, from the object store.
  readVersionFile(v, rel) {
    const f = v.files?.[rel];
    if (!f || !this.hasObj(f.h)) return null;
    return this.readObj(f.h).toString("utf8");
  }
}
