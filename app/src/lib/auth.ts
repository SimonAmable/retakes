import type { Context, MiddlewareHandler } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { AppEnv, Bindings, User } from "../types";
import { now, randomHex, rid, sha256Hex, unauthorized, forbidden, HANDLE_RE, RESERVED } from "./util";

const SESSION_COOKIE = "rt_session";
const SESSION_DAYS = 30;
const USER_COLS = "u.id, u.handle, u.name, u.avatar_url, u.plan, u.storage_bytes";

export async function createSession(c: Context<AppEnv>, userId: string) {
  const raw = randomHex(32);
  await c.env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await sha256Hex(raw), userId, now() + SESSION_DAYS * 86400_000)
    .run();
  setCookie(c, SESSION_COOKIE, raw, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function destroySession(c: Context<AppEnv>) {
  const raw = getCookie(c, SESSION_COOKIE);
  if (raw) await c.env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(await sha256Hex(raw)).run();
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}

export async function createToken(env: Bindings, userId: string, label: string | null) {
  const raw = `rtk_${randomHex(24)}`;
  await env.DB.prepare("INSERT INTO tokens (id, user_id, token_hash, label, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(rid("t"), userId, await sha256Hex(raw), label, now())
    .run();
  return raw;
}

// Who is calling: a CLI/agent token (Authorization: Bearer) or a browser session cookie.
export const loadUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("user", null);
  c.set("auth", null);
  const header = c.req.header("authorization");
  if (header?.startsWith("Bearer ")) {
    const hash = await sha256Hex(header.slice(7).trim());
    const row = await c.env.DB.prepare(
      `SELECT ${USER_COLS}, t.id AS token_id, t.last_used_at FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?`,
    )
      .bind(hash)
      .first<User & { token_id: string; last_used_at: number | null }>();
    if (!row) throw unauthorized("That token isn't valid any more.");
    if (!row.last_used_at || now() - row.last_used_at > 3600_000)
      c.executionCtx.waitUntil(c.env.DB.prepare("UPDATE tokens SET last_used_at = ? WHERE id = ?").bind(now(), row.token_id).run());
    const { token_id: _t, last_used_at: _l, ...user } = row;
    c.set("user", user);
    c.set("auth", "token");
  } else {
    const raw = getCookie(c, SESSION_COOKIE);
    if (raw) {
      const user = await c.env.DB.prepare(
        `SELECT ${USER_COLS} FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?`,
      )
        .bind(await sha256Hex(raw), now())
        .first<User>();
      if (user) {
        c.set("user", user);
        c.set("auth", "session");
      }
    }
  }
  // Cookie-authenticated writes must come from our own pages (CSRF guard).
  if (c.get("auth") === "session" && !["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
    const origin = c.req.header("origin");
    if (origin && origin !== new URL(c.req.url).origin) throw forbidden("Cross-site request blocked.");
  }
  await next();
};

export function requireUser(c: Context<AppEnv>): User {
  const u = c.get("user");
  if (!u) throw unauthorized();
  return u;
}

export function validHandle(h: string) {
  return HANDLE_RE.test(h) && !RESERVED.has(h.toLowerCase());
}

// Pick a free handle based on what the identity provider gave us.
export async function freeHandle(env: Bindings, wanted: string) {
  let base = wanted.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "user";
  if (!validHandle(base)) base = `${base}-1`.replace(/^-/, "u");
  for (let i = 0; i < 50; i++) {
    const h = i ? `${base}-${i + 1}` : base;
    const taken = await env.DB.prepare("SELECT 1 FROM users WHERE handle = ?").bind(h).first();
    if (!taken && validHandle(h)) return h;
  }
  return `${base}-${randomHex(3)}`;
}
