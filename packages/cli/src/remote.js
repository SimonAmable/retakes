import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BRAND } from "./brand.js";
import { fail, readJsonSync, writeJsonSync, progress } from "./util.js";

export function configDir() {
  if (process.platform === "win32" && process.env.APPDATA) return path.join(process.env.APPDATA, BRAND.configHome);
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), BRAND.configHome);
}

const credsFile = () => path.join(configDir(), "credentials.json");

export function readCreds() {
  return readJsonSync(credsFile(), { defaultRemote: null, remotes: {} });
}

export function writeCreds(creds) {
  writeJsonSync(credsFile(), creds);
  try {
    fs.chmodSync(credsFile(), 0o600);
  } catch {
    /* Windows: the file sits in the user's own profile */
  }
}

export const normRemote = (u) => String(u).trim().replace(/\/+$/, "");

export function remoteFor(repo, override) {
  if (override) return normRemote(override);
  if (process.env[BRAND.remoteEnv]) return normRemote(process.env[BRAND.remoteEnv]);
  if (repo?.config?.remote) return normRemote(repo.config.remote);
  const creds = readCreds();
  return normRemote(creds.defaultRemote || BRAND.defaultRemote);
}

export function tokenFor(remote) {
  if (process.env[BRAND.tokenEnv]) return process.env[BRAND.tokenEnv];
  return readCreds().remotes?.[remote]?.token ?? null;
}

export function needToken(remote) {
  const t = tokenFor(remote);
  if (!t) fail(`Not logged in to ${remote}. Run \`${BRAND.bin} login\` (or set ${BRAND.tokenEnv}).`);
  return t;
}

export async function api(remote, method, route, { token, json, body, headers = {}, raw = false } = {}) {
  const h = { ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  if (json !== undefined) {
    h["content-type"] = "application/json";
    body = JSON.stringify(json);
  }
  let res;
  try {
    res = await fetch(remote + route, { method, headers: h, body });
  } catch (e) {
    fail(`Can't reach ${remote} (${e.cause?.code || e.message}).`);
  }
  if (raw) {
    if (!res.ok) fail(`${method} ${route} → ${res.status} ${await res.text().catch(() => "")}`.trim());
    return res;
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const msg = data?.error || text.slice(0, 300) || res.statusText;
    if (res.status === 401) fail(`${msg}\nRun \`${BRAND.bin} login\` again.`);
    fail(`${msg} (${res.status})`);
  }
  return data;
}

const SINGLE_LIMIT = 90 * 1024 * 1024;
const PART_SIZE = 50 * 1024 * 1024;

// Upload one object by its hash. Large files go up in parts (Workers cap a request body near 100 MB).
export async function uploadBlob(remote, token, { hash, size, file, contentType = "application/octet-stream", label }) {
  if (size <= SINGLE_LIMIT) {
    const blob = await fs.openAsBlob(file, { type: contentType });
    await api(remote, "PUT", `/api/blobs/${hash}`, { token, body: blob, headers: { "content-type": contentType, "x-size": String(size) } });
    progress(label, size, size);
    return;
  }
  const { uploadId } = await api(remote, "POST", `/api/blobs/${hash}/uploads`, { token, json: { size, contentType } });
  const parts = [];
  const fd = fs.openSync(file, "r");
  try {
    let n = 1;
    for (let off = 0; off < size; off += PART_SIZE, n++) {
      const len = Math.min(PART_SIZE, size - off);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, off);
      const part = await api(remote, "PUT", `/api/blobs/${hash}/uploads/${encodeURIComponent(uploadId)}/${n}`, {
        token,
        body: buf,
        headers: { "content-type": "application/octet-stream" },
      });
      parts.push(part);
      progress(label, off + len, size);
    }
  } finally {
    fs.closeSync(fd);
  }
  await api(remote, "POST", `/api/blobs/${hash}/uploads/${encodeURIComponent(uploadId)}/complete`, { token, json: { parts, size } });
}

export async function download(remote, token, route, dest) {
  const res = await api(remote, "GET", route, { token, raw: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  return buf.length;
}
