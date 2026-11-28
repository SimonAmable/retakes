import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { AppEnv } from "../types";
import { createSession, destroySession, freeHandle, validHandle } from "../lib/auth";
import { badRequest, notFound, now, randomHex, rid } from "../lib/util";

export const auth = new Hono<AppEnv>();

const safeNext = (n: unknown) => (typeof n === "string" && n.startsWith("/") && !n.startsWith("//") ? n : "/");

auth.get("/auth/github", (c) => {
  if (!c.env.GITHUB_CLIENT_ID) throw notFound("GitHub sign-in isn't configured.");
  const state = randomHex(16);
  const secure = new URL(c.req.url).protocol === "https:";
  setCookie(c, "rt_oauth", JSON.stringify({ state, next: safeNext(c.req.query("next")) }), { httpOnly: true, secure, sameSite: "Lax", path: "/", maxAge: 600 });
  const u = new URL("https://github.com/login/oauth/authorize");
  u.searchParams.set("client_id", c.env.GITHUB_CLIENT_ID);
  u.searchParams.set("redirect_uri", `${new URL(c.req.url).origin}/auth/github/callback`);
  u.searchParams.set("scope", "read:user");
  u.searchParams.set("state", state);
  return c.redirect(u.toString());
});

auth.get("/auth/github/callback", async (c) => {
  const saved = JSON.parse(getCookie(c, "rt_oauth") ?? "{}") as { state?: string; next?: string };
  deleteCookie(c, "rt_oauth", { path: "/" });
  if (!saved.state || saved.state !== c.req.query("state")) throw badRequest("Sign-in expired. Try again.");
  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ client_id: c.env.GITHUB_CLIENT_ID, client_secret: c.env.GITHUB_CLIENT_SECRET, code: c.req.query("code") }),
  });
  const tok = (await tokenRes.json()) as { access_token?: string };
  if (!tok.access_token) throw badRequest("GitHub didn't accept the sign-in.");
  const ghRes = await fetch("https://api.github.com/user", {
    headers: { authorization: `Bearer ${tok.access_token}`, accept: "application/vnd.github+json", "user-agent": "retakes-app" },
  });
  const gh = (await ghRes.json()) as { id: number; login: string; name: string | null; avatar_url: string | null };
  if (!gh.id) throw badRequest("Couldn't read your GitHub profile.");
  let user = await c.env.DB.prepare("SELECT id FROM users WHERE github_id = ?").bind(String(gh.id)).first<{ id: string }>();
  if (user) {
    await c.env.DB.prepare("UPDATE users SET name = ?, avatar_url = ? WHERE id = ?").bind(gh.name, gh.avatar_url, user.id).run();
  } else {
    const id = rid("u");
    await c.env.DB.prepare("INSERT INTO users (id, handle, name, avatar_url, github_id, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, await freeHandle(c.env, gh.login), gh.name, gh.avatar_url, String(gh.id), now())
      .run();
    user = { id };
  }
  await createSession(c, user.id);
  return c.redirect(safeNext(saved.next));
});

// Local development only: log in as any handle (creates the account).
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
