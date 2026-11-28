export const now = () => Date.now();

const ALPHA = "0123456789abcdefghijklmnopqrstuvwxyz";
export function rid(prefix: string, len = 14) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let s = "";
  for (const b of bytes) s += ALPHA[b % 36];
  return `${prefix}_${s}`;
}

export function randomHex(bytes = 32) {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(input: string | ArrayBuffer) {
  const data = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const d = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

// The public service. The CLI defaults to it (packages/cli/src/brand.js), so prompts shown
// there can leave out --remote; every other server includes it.
export const DEFAULT_REMOTE = "https://retakes.simonamable.workers.dev";
export const remoteFlag = (origin: string) => (origin === DEFAULT_REMOTE ? "" : ` --remote ${origin}`);

export const HASH_RE = /^[a-f0-9]{64}$/;
export const HANDLE_RE = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i;
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9._-]{0,78}[a-z0-9])?$/i;

export const RESERVED = new Set([
  "api", "auth", "login", "logout", "settings", "pricing", "explore", "device", "static", "media", "docs",
  "new", "about", "billing", "admin", "help", "blog", "terms", "privacy", "favicon.ico", "robots.txt",
]);

export function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const badRequest = (m: string) => new HttpError(400, m);
export const unauthorized = (m = "Log in first.") => new HttpError(401, m);
export const forbidden = (m = "You can't do that.") => new HttpError(403, m);
export const notFound = (m = "Not found.") => new HttpError(404, m);

export function slugify(s: string) {
  return (
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_]+/g, "-")
      .replace(/-+/g, "-")
      .slice(0, 60) || "video"
  );
}

export function humanBytes(n: number | null | undefined) {
  if (n == null) return "–";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 && i ? v.toFixed(1) : Math.round(v)} ${u[i]}`;
}

export function ago(ms: number) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(ms).toISOString().slice(0, 10);
}

export function fmtTime(t: number | null | undefined) {
  if (t == null) return "–";
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, "0")}`;
}

export function clampStr(s: unknown, max: number): string | null {
  if (typeof s !== "string") return null;
  const t = s.trim();
  return t ? t.slice(0, max) : null;
}
