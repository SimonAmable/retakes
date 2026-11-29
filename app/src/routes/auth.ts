import { Hono } from "hono";
import type { Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { AppEnv, Bindings } from "../types";
import { createSession, destroySession, freeHandle, validHandle } from "../lib/auth";
import { isSelfHosted } from "../lib/plans";
import { badRequest, HttpError, notFound, now, randomHex, rid, toHex } from "../lib/util";

export const auth = new Hono<AppEnv>();

const safeNext = (n: unknown) => (typeof n === "string" && n.startsWith("/") && !n.startsWith("//") ? n : "/");

// Which ways in this server offers. Each turns on when its secrets are set.
export function signInMethods(env: Bindings) {
  return {
    google: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    password: !!env.OWNER_PASSWORD,
    // Anyone can make a username + password account on the hosted service. A self-hosted copy
    // has its single owner password instead.
    accounts: !isSelfHosted(env),
    dev: env.DEV_LOGIN === "1",
  };
}

export async function ownerExists(env: Bindings) {
  return !!(await env.DB.prepare("SELECT 1 FROM users WHERE is_owner = 1").first());
}

// A self-hosted server runs on the owner's bill, so new Google accounts must be on ALLOWED_EMAILS
// ("*" lets anyone in). The hosted service is open to everyone.
const allowList = (env: Bindings) =>
  (env.ALLOWED_EMAILS ?? "").split(/[\s,]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);

function signupAllowed(env: Bindings, email: string | undefined, verified: boolean) {
  if (!isSelfHosted(env)) return true;
  const list = allowList(env);
  if (list.includes("*")) return true;
  return !!email && verified && list.includes(email.toLowerCase());
}

const loginError = (c: Context<AppEnv>, code: string, next: string) =>
  c.redirect(`/login?error=${code}&next=${encodeURIComponent(next)}`);

// ── Google ───────────────────────────────────────────────────────────────────
const googleRedirect = (c: Context<AppEnv>) => `${new URL(c.req.url).origin}/auth/google/callback`;

auth.get("/auth/google", (c) => {
  if (!signInMethods(c.env).google) throw notFound("Google sign-in isn't set up on this server.");
  const state = randomHex(16);
  const secure = new URL(c.req.url).protocol === "https:";
  setCookie(c, "rt_oauth", JSON.stringify({ state, next: safeNext(c.req.query("next")) }), { httpOnly: true, secure, sameSite: "Lax", path: "/", maxAge: 600 });
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.searchParams.set("client_id", c.env.GOOGLE_CLIENT_ID!);
  u.searchParams.set("redirect_uri", googleRedirect(c));
  u.searchParams.set("response_type", "code");
  // The email is only requested when there's an allowlist to check it against. It is never stored.
  const needEmail = isSelfHosted(c.env) && !allowList(c.env).includes("*");
  u.searchParams.set("scope", needEmail ? "openid profile email" : "openid profile");
  u.searchParams.set("state", state);
  u.searchParams.set("prompt", "select_account");
  return c.redirect(u.toString());
});

type GoogleClaims = {
  iss?: string; aud?: string; exp?: number; sub?: string;
  name?: string; given_name?: string; picture?: string; email?: string; email_verified?: boolean;
};

function decodeJwtPayload(jwt: string): GoogleClaims {
  const part = jwt.split(".")[1] ?? "";
  const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0))));
}

auth.get("/auth/google/callback", async (c) => {
  const saved = JSON.parse(getCookie(c, "rt_oauth") ?? "{}") as { state?: string; next?: string };
  deleteCookie(c, "rt_oauth", { path: "/" });
  const next = safeNext(saved.next);
  if (c.req.query("error")) return loginError(c, "cancelled", next);
  if (!saved.state || saved.state !== c.req.query("state")) throw badRequest("Sign-in expired. Try again.");
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: c.req.query("code") ?? "",
      client_id: c.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: c.env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: googleRedirect(c),
      grant_type: "authorization_code",
    }),
  });
  const tok = (await tokenRes.json()) as { id_token?: string };
  if (!tok.id_token) throw badRequest("Google didn't accept the sign-in.");
  // The ID token came straight from Google's token endpoint over TLS, so its claims can be trusted
  // without checking the signature; the audience, issuer and expiry are still checked.
  const g = decodeJwtPayload(tok.id_token);
  const issOk = g.iss === "https://accounts.google.com" || g.iss === "accounts.google.com";
  if (!g.sub || !issOk || g.aud !== c.env.GOOGLE_CLIENT_ID || !g.exp || g.exp * 1000 < now()) throw badRequest("Couldn't verify the Google sign-in.");

  let user = await c.env.DB.prepare("SELECT id FROM users WHERE google_id = ?").bind(g.sub).first<{ id: string }>();
  if (user) {
    await c.env.DB.prepare("UPDATE users SET name = ?, avatar_url = ? WHERE id = ?").bind(g.name ?? null, g.picture ?? null, user.id).run();
  } else {
    if (!signupAllowed(c.env, g.email, g.email_verified === true)) return loginError(c, "not-invited", next);
    const id = rid("u");
    await c.env.DB.prepare("INSERT INTO users (id, handle, name, avatar_url, google_id, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, await freeHandle(c.env, g.given_name || g.name || "user"), g.name ?? null, g.picture ?? null, g.sub, now())
      .run();
    user = { id };
  }
  await createSession(c, user.id);
  return c.redirect(next);
});

// ── Owner password: self-hosting without setting up any OAuth app ────────────
const MAX_FAILURES = 8; // per IP, per 15 minutes

async function sameSecret(a: string, b: string) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  return crypto.subtle.timingSafeEqual(ha, hb);
}

auth.post("/auth/password", async (c) => {
  if (!signInMethods(c.env).password) throw notFound();
  const form = await c.req.formData();
  const next = safeNext(form.get("next"));
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  const fails = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM login_failures WHERE ip = ? AND at > ?")
    .bind(ip, now() - 15 * 60_000)
    .first<{ n: number }>();
  if ((fails?.n ?? 0) >= MAX_FAILURES) throw new HttpError(429, "Too many wrong passwords. Wait 15 minutes and try again.");

  if (!(await sameSecret(String(form.get("password") ?? ""), c.env.OWNER_PASSWORD!))) {
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO login_failures (ip, at) VALUES (?, ?)").bind(ip, now()),
      c.env.DB.prepare("DELETE FROM login_failures WHERE at < ?").bind(now() - 86400_000),
    ]);
    await new Promise((r) => setTimeout(r, 400));
    return loginError(c, "password", next);
  }
  await c.env.DB.prepare("DELETE FROM login_failures WHERE ip = ?").bind(ip).run();

  let owner = await c.env.DB.prepare("SELECT id FROM users WHERE is_owner = 1").first<{ id: string }>();
  if (!owner) {
    // First sign-in: the owner picks the handle that appears in their project URLs.
    const handle = String(form.get("handle") ?? "").trim().toLowerCase();
    if (!validHandle(handle)) return loginError(c, "handle", next);
    if (await c.env.DB.prepare("SELECT 1 FROM users WHERE handle = ?").bind(handle).first()) return loginError(c, "handle-taken", next);
    const id = rid("u");
    await c.env.DB.prepare("INSERT INTO users (id, handle, name, is_owner, created_at) VALUES (?, ?, ?, 1, ?)").bind(id, handle, handle, now()).run();
    owner = { id };
  }
  await createSession(c, owner.id);
  return c.redirect(next);
});

// ── Username/email + password accounts (hosted service) ──────────────────────
// PBKDF2-SHA256 at the most iterations Workers allows, with a per-user salt.
const PBKDF2_ITERATIONS = 100_000;
const MIN_PASSWORD = 8;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_SIGNUPS = 5; // per IP, per hour

async function pbkdf2(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
}

async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toHex(salt.buffer)}$${toHex(await pbkdf2(password, salt, PBKDF2_ITERATIONS))}`;
}

const fromHex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16));

// Unknown accounts still pay for one hash, so timing doesn't reveal which usernames exist.
const DUMMY_HASH = `pbkdf2$${PBKDF2_ITERATIONS}$${"00".repeat(16)}$${"00".repeat(32)}`;

async function checkPassword(password: string, stored: string) {
  const [kind, iter, salt, hash] = stored.split("$");
  if (kind !== "pbkdf2" || !iter || !salt || !hash) return false;
  const got = await pbkdf2(password, fromHex(salt), Number(iter));
  const want = fromHex(hash);
  return got.byteLength === want.byteLength && crypto.subtle.timingSafeEqual(got, want);
}

async function tooManyFailures(env: Bindings, ip: string) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM login_failures WHERE ip = ? AND at > ?").bind(ip, now() - 15 * 60_000).first<{ n: number }>();
  return (r?.n ?? 0) >= MAX_FAILURES;
}

async function recordFailure(env: Bindings, ip: string) {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO login_failures (ip, at) VALUES (?, ?)").bind(ip, now()),
    env.DB.prepare("DELETE FROM login_failures WHERE at < ?").bind(now() - 86400_000),
  ]);
}

const signupError = (c: Context<AppEnv>, code: string, next: string) =>
  c.redirect(`/login?mode=signup&error=${code}&next=${encodeURIComponent(next)}`);

auth.post("/auth/signup", async (c) => {
  if (!signInMethods(c.env).accounts) throw notFound();
  const form = await c.req.formData();
  const next = safeNext(form.get("next"));
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  const handle = String(form.get("handle") ?? "").trim().toLowerCase();
  const email = String(form.get("email") ?? "").trim().toLowerCase() || null;
  const password = String(form.get("password") ?? "");

  if (!validHandle(handle)) return signupError(c, "handle", next);
  if (email && (!EMAIL_RE.test(email) || email.length > 254)) return signupError(c, "email", next);
  if (password.length < MIN_PASSWORD || password.length > 200) return signupError(c, "short-password", next);
  const recent = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM signups WHERE ip = ? AND at > ?").bind(ip, now() - 3600_000).first<{ n: number }>();
  if ((recent?.n ?? 0) >= MAX_SIGNUPS) throw new HttpError(429, "Too many new accounts from here. Try again in an hour.");
  if (await c.env.DB.prepare("SELECT 1 FROM users WHERE handle = ?").bind(handle).first()) return signupError(c, "handle-taken", next);
  if (email && (await c.env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first())) return signupError(c, "email-taken", next);

  const id = rid("u");
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO users (id, handle, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, handle, handle, email, await hashPassword(password), now()),
    c.env.DB.prepare("INSERT INTO signups (ip, at) VALUES (?, ?)").bind(ip, now()),
    c.env.DB.prepare("DELETE FROM signups WHERE at < ?").bind(now() - 86400_000),
  ]);
  await createSession(c, id);
  return c.redirect(next);
});

auth.post("/auth/signin", async (c) => {
  if (!signInMethods(c.env).accounts) throw notFound();
  const form = await c.req.formData();
  const next = safeNext(form.get("next"));
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  if (await tooManyFailures(c.env, ip)) throw new HttpError(429, "Too many wrong passwords. Wait 15 minutes and try again.");

  // Either the username or the email works.
  const login = String(form.get("login") ?? "").trim().toLowerCase();
  const user = login
    ? await c.env.DB.prepare(`SELECT id, password_hash FROM users WHERE ${login.includes("@") ? "email" : "handle"} = ?`).bind(login).first<{ id: string; password_hash: string | null }>()
    : null;
  const ok = await checkPassword(String(form.get("password") ?? ""), user?.password_hash ?? DUMMY_HASH);
  if (!user?.password_hash || !ok) {
    await recordFailure(c.env, ip);
    return c.redirect(`/login?error=signin&next=${encodeURIComponent(next)}`);
  }
  await c.env.DB.prepare("DELETE FROM login_failures WHERE ip = ?").bind(ip).run();
  await createSession(c, user.id);
  return c.redirect(next);
});

// ── Local development only: log in as any handle (creates the account) ──────
auth.post("/auth/dev", async (c) => {
  if (c.env.DEV_LOGIN !== "1") throw notFound();
  const form = await c.req.formData();
  const handle = String(form.get("handle") ?? "").trim().toLowerCase();
  if (!validHandle(handle)) throw badRequest("Pick a handle: letters, numbers and dashes.");
  let user = await c.env.DB.prepare("SELECT id FROM users WHERE handle = ?").bind(handle).first<{ id: string }>();
  if (!user) {
    const id = rid("u");
    await c.env.DB.prepare("INSERT INTO users (id, handle, name, created_at) VALUES (?, ?, ?, ?)").bind(id, handle, handle, now()).run();
    user = { id };
  }
  await createSession(c, user.id);
  return c.redirect(safeNext(form.get("next")));
});

auth.post("/logout", async (c) => {
  await destroySession(c);
  return c.redirect("/");
});
