import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
export const c = {
  dim: paint("2"),
  bold: paint("1"),
  green: paint("32"),
  yellow: paint("33"),
  red: paint("31"),
  cyan: paint("36"),
  magenta: paint("35"),
};

export class CliError extends Error {}
export function fail(message) {
  throw new CliError(message);
}

export function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(file)
      .on("error", reject)
      .on("data", (d) => h.update(d))
      .on("end", () => resolve(h.digest("hex")));
  });
}

export const sha256Buffer = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

export const toPosix = (p) => p.split(path.sep).join("/");

export function humanBytes(n) {
  if (n == null) return "?";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 && i ? v.toFixed(1) : Math.round(v)} ${u[i]}`;
}

export function ago(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function fmtTime(t) {
  if (t == null || Number.isNaN(t)) return "-";
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, "0")}`;
}

export function readJsonSync(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export function writeJsonSync(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  fs.renameSync(tmp, file);
}

export function openBrowser(url) {
  try {
    const opts = { stdio: "ignore", detached: true };
    if (process.platform === "win32") spawn("rundll32", ["url.dll,FileProtocolHandler", url], opts).unref();
    else if (process.platform === "darwin") spawn("open", [url], opts).unref();
    else spawn("xdg-open", [url], opts).unref();
  } catch {
    /* the URL is printed anyway */
  }
}

// Which agent is running this command (recorded on each version).
export function detectAgent() {
  const env = process.env;
  if (env.RETAKES_AGENT) return env.RETAKES_AGENT;
  if (env.CLAUDECODE || env.CLAUDE_CODE_ENTRYPOINT) return "claude-code";
  if (Object.keys(env).some((k) => k.startsWith("CODEX_"))) return "codex";
  if (env.CURSOR_TRACE_ID || env.CURSOR_AGENT) return "cursor";
  return "human";
}

// "handle/slug", "handle/slug@3" or a full URL like https://host/handle/slug/v/3
export function parseTarget(input) {
  if (!input) fail("Name a project: handle/slug (optionally @version).");
  let s = input.trim();
  let host = null;
  const url = /^https?:\/\/[^/]+/i.exec(s);
  if (url) {
    host = url[0];
    s = s.slice(url[0].length).replace(/^\/+/, "");
    const m = /^([^/]+)\/([^/?#]+)(?:\/v\/(\d+))?/.exec(s);
    if (!m) fail(`Can't read a project from ${input}`);
    return { host, handle: m[1], slug: m[2], number: m[3] ? Number(m[3]) : null };
  }
  const m = /^@?([^/\s]+)\/([^@\s/]+)(?:@v?(\d+))?$/.exec(s);
  if (!m) fail(`Expected handle/slug or handle/slug@3, got "${input}"`);
  return { host, handle: m[1], slug: m[2], number: m[3] ? Number(m[3]) : null };
}

export function slugify(s) {
  return (
    String(s)
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_]+/g, "-")
      .replace(/-+/g, "-")
      .slice(0, 60) || "video"
  );
}

export function progress(label, done, total) {
  if (!process.stdout.isTTY) return;
  const pct = total ? Math.floor((done / total) * 100) : 100;
  process.stdout.write(`\r  ${label} ${pct}% (${humanBytes(done)} / ${humanBytes(total)})   `);
  if (done >= total) process.stdout.write("\n");
}
