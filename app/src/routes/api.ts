import { Hono, type Context } from "hono";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = Context<AppEnv, any, any>;
import type { AppEnv, Manifest, ProjectRow, Scene, VersionRow } from "../types";
import { requireUser, createToken } from "../lib/auth";
import { planFor } from "../lib/plans";
import { serveObject } from "../lib/media";
import {
  blobKey, canRead, canWrite, createProject, forkProject, manifestKey, projectByHandle, projectById, projectJson,
  pruneRenders, readManifest, readable, resolveHashes, sceneAt, timelineOf, versionByNumber, versionJson, versionWithProject, versionsOf,
} from "../lib/data";
import {
  HASH_RE, SLUG_RE, HttpError, badRequest, chunk, clampStr, forbidden, humanBytes, notFound, now, rid, toHex,
} from "../lib/util";

export const api = new Hono<AppEnv>();

const SINGLE_MAX = 95 * 1024 * 1024;
const PART_SIZE = 50 * 1024 * 1024;

async function body<T = Record<string, unknown>>(c: { req: { json: () => Promise<unknown> } }): Promise<T> {
  try {
    return (await c.req.json()) as T;
  } catch {
    throw badRequest("Send a JSON body.");
  }
}

// â”€â”€ CLI login (device flow) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
api.post("/cli/device", async (c) => {
  const b = await body<{ label?: string }>(c).catch(() => ({}) as { label?: string });
  const deviceCode = rid("d", 32);
  const alphabet = "BCDFGHJKLMNPQRSTVWXZ";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const userCode = [...bytes].map((x) => alphabet[x % alphabet.length]).join("").replace(/^(.{4})/, "$1-");
  await c.env.DB.prepare("INSERT INTO device_codes (device_code, user_code, label, expires_at) VALUES (?, ?, ?, ?)")
    .bind(deviceCode, userCode, clampStr(b.label, 80), now() + 10 * 60_000)
    .run();
  const origin = new URL(c.req.url).origin;
  return c.json({ deviceCode, userCode, verifyUrl: `${origin}/device?code=${userCode}`, interval: 2, expiresIn: 600 });
});

api.get("/cli/device/:code", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM device_codes WHERE device_code = ?")
    .bind(c.req.param("code"))
    .first<{ device_code: string; user_id: string | null; token: string | null; expires_at: number }>();
  if (!row || row.expires_at < now()) return c.json({ status: "expired" });
  if (!row.user_id || !row.token) return c.json({ status: "pending" });
  await c.env.DB.prepare("DELETE FROM device_codes WHERE device_code = ?").bind(row.device_code).run();
  const user = await c.env.DB.prepare("SELECT handle FROM users WHERE id = ?").bind(row.user_id).first<{ handle: string }>();
  return c.json({ status: "approved", token: row.token, user });
});

// For people who'd rather paste a token (CI, agents in sandboxes).
api.post("/tokens", async (c) => {
  const user = requireUser(c);
  if (c.get("auth") !== "session") throw forbidden("Create tokens from the website.");
  const b = await body<{ label?: string }>(c);
  return c.json({ token: await createToken(c.env, user.id, clampStr(b.label, 80) ?? "token") });
});

api.get("/me", (c) => {
  const user = requireUser(c);
  const plan = planFor(c.env, user);
  return c.json({ user: { id: user.id, handle: user.handle, name: user.name }, plan, usage: { bytes: user.storage_bytes, limit: plan.storageBytes } });
});

// â”€â”€ Projects â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
api.post("/projects", async (c) => {
  const user = requireUser(c);
  const plan = planFor(c.env, user);
  const b = await body<{ slug?: string; title?: string; engine?: string; visibility?: string; link?: boolean; forkedFrom?: { handle: string; slug: string; number: number; kind?: string } | null }>(c);
  const slug = clampStr(b.slug, 80);
  if (!slug || !SLUG_RE.test(slug)) throw badRequest("Pick a slug: letters, numbers, dots, dashes.");
  // A first push makes a new project (taking slug-2 if needed). `link` reattaches a folder
  // whose local config was lost to the project it already pushed to.
  if (b.link) {
    const existing = await c.env.DB.prepare(
      "SELECT p.*, u.handle, u.avatar_url FROM projects p JOIN users u ON u.id = p.owner_id WHERE p.owner_id = ? AND p.slug = ?",
    )
      .bind(user.id, slug)
      .first<ProjectRow>();
    if (existing) return c.json({ project: projectJson(existing), created: false });
  }
  // Private unless the pusher explicitly asks for public.
  const visibility = b.visibility === "public" ? "public" : "private";
  if (visibility === "private" && !plan.privateProjects) throw new HttpError(402, "Private projects aren't available on this plan.");
  let forkedFromVersionId: string | null = null;
  let forkKind: string | null = null;
  if (b.forkedFrom?.handle && b.forkedFrom.slug) {
    const src = await projectByHandle(c.env, b.forkedFrom.handle, b.forkedFrom.slug);
    if (src && canRead(src, user)) {
      const v = await versionByNumber(c.env, src.id, Number(b.forkedFrom.number));
      if (v) {
        forkedFromVersionId = v.id;
        forkKind = b.forkedFrom.kind === "remix" ? "remix" : "fork";
      }
    }
  }
  const p = await createProject(c.env, user, {
    slug,
    title: clampStr(b.title, 120) ?? slug,
    engine: clampStr(b.engine, 30) ?? "generic",
    visibility,
    forkedFromVersionId,
    forkKind,
  });
  return c.json({ project: projectJson(p), created: true }, 201);
});

api.get("/p/:handle/:slug", async (c) => {
  const p = readable(await projectByHandle(c.env, c.req.param("handle"), c.req.param("slug")), c.get("user"));
  const versions = await versionsOf(c.env, p.id);
  return c.json({ project: projectJson(p, versions[0]?.number ?? null), versions: versions.map(versionJson) });
});

api.get("/p/:handle/:slug/versions/:n", async (c) => {
  const p = readable(await projectByHandle(c.env, c.req.param("handle"), c.req.param("slug")), c.get("user"));
  const v = await versionByNumber(c.env, p.id, Number(c.req.param("n")));
  if (!v) throw notFound("No such version.");
  return c.json({ version: versionJson(v), files: await readManifest(c.env, v) });
});

async function ownedProject(c: Ctx, id: string) {
  const user = requireUser(c);
  const p = await projectById(c.env, id);
  if (!p || !canWrite(p, user)) throw notFound("No such project (or it isn't yours).");
  return { user, p };
}

api.patch("/projects/:id", async (c) => {
  const { user, p } = await ownedProject(c, c.req.param("id"));
  const b = await body<{ title?: string; description?: string; visibility?: string }>(c);
  const vis = b.visibility === "private" || b.visibility === "public" ? b.visibility : p.visibility;
  if (vis === "private" && !planFor(c.env, user).privateProjects) throw new HttpError(402, "Private projects aren't available on this plan.");
  await c.env.DB.prepare("UPDATE projects SET title = ?, description = ?, visibility = ?, updated_at = ? WHERE id = ?")
    .bind(clampStr(b.title, 120) ?? p.title, b.description !== undefined ? clampStr(b.description, 2000) : p.description, vis, now(), p.id)
    .run();
  return c.json({ ok: true });
});

api.post("/projects/:id/blobs/missing", async (c) => {
  const { user, p } = await ownedProject(c, c.req.param("id"));
  const b = await body<{ hashes?: string[] }>(c);
  const hashes = (b.hashes ?? []).filter((h) => HASH_RE.test(h));
  if (hashes.length > 20000) throw badRequest("Too many files in one version (20,000 max).");
  const found = await resolveHashes(c.env, user.id, p, hashes);
  return c.json({ missing: [...new Set(hashes)].filter((h) => !found.has(h)) });
});

// â”€â”€ Uploads (content-addressed, per-uploader namespace) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
async function checkQuota(c: Ctx, size: number) {
  const user = requireUser(c);
  const plan = planFor(c.env, user);
  if (plan.storageBytes != null && user.storage_bytes + size > plan.storageBytes)
    throw new HttpError(
      402,
      `Storage full: ${humanBytes(user.storage_bytes)} of ${humanBytes(plan.storageBytes)} used and this file is ${humanBytes(size)}. Upgrade, or delete projects you don't need.`,
    );
  return user;
}

async function recordBlob(c: Ctx, ownerId: string, hash: string, key: string, size: number, verified: boolean) {
  const r = await c.env.DB.prepare(
    "INSERT INTO blobs (owner_id, hash, r2_key, size, verified, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
  )
    .bind(ownerId, hash, key, size, verified ? 1 : 0, now())
    .run();
  if (r.meta.changes) await c.env.DB.prepare("UPDATE users SET storage_bytes = storage_bytes + ? WHERE id = ?").bind(size, ownerId).run();
}

api.put("/blobs/:hash", async (c) => {
  const hash = c.req.param("hash");
  if (!HASH_RE.test(hash)) throw badRequest("Bad hash.");
  const size = Number(c.req.header("content-length") ?? c.req.header("x-size"));
  if (!Number.isFinite(size) || size < 0) throw badRequest("Send Content-Length.");
  if (size > SINGLE_MAX) throw badRequest("Files over 95 MB go through /uploads (multipart).");
  const user = await checkQuota(c, size);
  const existing = await c.env.DB.prepare("SELECT 1 FROM blobs WHERE owner_id = ? AND hash = ?").bind(user.id, hash).first();
  if (existing) return c.json({ ok: true, existed: true });
  const key = blobKey(user.id, hash);
  const contentType = c.req.header("content-type") || "application/octet-stream";
  if (!c.req.raw.body) throw badRequest("Empty body.");
  const [toStore, toHash] = c.req.raw.body.tee();
  const digest = new crypto.DigestStream("SHA-256");
  await Promise.all([
    c.env.BUCKET.put(key, toStore.pipeThrough(new FixedLengthStream(size)), { httpMetadata: { contentType } }),
    toHash.pipeTo(digest),
  ]);
  const got = toHex(await digest.digest);
  if (got !== hash) {
    await c.env.BUCKET.delete(key);
    throw badRequest(`Hash mismatch: the body hashes to ${got.slice(0, 12)}â€¦`);
  }
  await recordBlob(c, user.id, hash, key, size, true);
  return c.json({ ok: true }, 201);
});

api.post("/blobs/:hash/uploads", async (c) => {
  const hash = c.req.param("hash");
  if (!HASH_RE.test(hash)) throw badRequest("Bad hash.");
  const b = await body<{ size?: number; contentType?: string }>(c);
  const size = Number(b.size);
  if (!Number.isFinite(size) || size <= 0) throw badRequest("Send the file size.");
  const user = await checkQuota(c, size);
  const mpu = await c.env.BUCKET.createMultipartUpload(blobKey(user.id, hash), {
    httpMetadata: { contentType: clampStr(b.contentType, 100) ?? "application/octet-stream" },
  });
  return c.json({ uploadId: mpu.uploadId, partSize: PART_SIZE });
});

api.put("/blobs/:hash/uploads/:uploadId/:part", async (c) => {
  const user = requireUser(c);
  const hash = c.req.param("hash");
  if (!HASH_RE.test(hash)) throw badRequest("Bad hash.");
  const n = Number(c.req.param("part"));
  if (!Number.isInteger(n) || n < 1 || n > 10000) throw badRequest("Bad part number.");
  const mpu = c.env.BUCKET.resumeMultipartUpload(blobKey(user.id, hash), c.req.param("uploadId"));
  const part = await mpu.uploadPart(n, await c.req.arrayBuffer());
  return c.json(part);
});

api.post("/blobs/:hash/uploads/:uploadId/complete", async (c) => {
  const user = requireUser(c);
  const hash = c.req.param("hash");
  if (!HASH_RE.test(hash)) throw badRequest("Bad hash.");
  const b = await body<{ parts?: R2UploadedPart[]; size?: number }>(c);
  const key = blobKey(user.id, hash);
  const mpu = c.env.BUCKET.resumeMultipartUpload(key, c.req.param("uploadId"));
  const obj = await mpu.complete(b.parts ?? []);
  if (b.size != null && obj.size !== Number(b.size)) {
    await c.env.BUCKET.delete(key);
    throw badRequest("Size mismatch after upload.");
  }
  // Multipart bodies can't be hashed on the fly; they stay in the uploader's own namespace, so a
  // wrong hash only ever affects the uploader.
  await recordBlob(c, user.id, hash, key, obj.size, false);
  return c.json({ ok: true }, 201);
});

// â”€â”€ Versions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
type PushBody = {
  number: number;
  parent?: number | null;
  message?: string;
  prompt?: string;
  agent?: string;
  engine?: string;
  createdAt?: string;
  files: Manifest;
  render?: { h: string; s: number; path?: string; duration?: number; width?: number; height?: number; fps?: number } | null;
  poster?: { h: string } | null;
  preview?: { h: string } | null;
  timeline?: Scene[];
  resolves?: string[];
  starred?: boolean;
};

api.post("/projects/:id/versions", async (c) => {
  const { user, p } = await ownedProject(c, c.req.param("id"));
  const b = await body<PushBody>(c);
  const number = Number(b.number);
  if (!Number.isInteger(number) || number < 1) throw badRequest("Bad version number.");
  if (await versionByNumber(c.env, p.id, number))
    throw new HttpError(409, `v${number} already exists on the server. Another machine pushed it first.`);
  if (!b.files || typeof b.files !== "object") throw badRequest("Missing file manifest.");
  const files: Manifest = {};
  for (const [path, f] of Object.entries(b.files)) {
    if (path.length > 500 || path.includes("..") || path.startsWith("/") || !f || !HASH_RE.test(f.h)) throw badRequest(`Bad manifest entry: ${path}`);
    files[path] = { h: f.h, s: Number(f.s) || 0 };
  }
  const need = new Set(Object.values(files).map((f) => f.h));
  for (const x of [b.render, b.poster, b.preview]) if (x?.h) {
    if (!HASH_RE.test(x.h)) throw badRequest("Bad media hash.");
    need.add(x.h);
  }
  const found = await resolveHashes(c.env, user.id, p, [...need]);
  const missing = [...need].filter((h) => !found.has(h));
  if (missing.length) return c.json({ error: `${missing.length} objects weren't uploaded.`, missing }, 400);

  const id = rid("v");
  const t = Number.isFinite(Date.parse(b.createdAt ?? "")) ? Math.min(Date.parse(b.createdAt!), now()) : now();
  const timeline = Array.isArray(b.timeline)
    ? b.timeline.slice(0, 500).map((s) => ({ id: String(s.id).slice(0, 100), file: s.file ? String(s.file).slice(0, 300) : null, start: Number(s.start), duration: Number(s.duration) }))
    : [];
  await c.env.BUCKET.put(manifestKey(id), JSON.stringify(files), { httpMetadata: { contentType: "application/json" } });
  const sourceBytes = Object.values(files).reduce((n, f) => n + f.s, 0);
  const stmts = [
    c.env.DB.prepare(
      `INSERT INTO versions (id, project_id, number, parent_number, message, prompt, agent, engine, manifest_key, file_count, source_bytes,
        render_hash, render_path, render_bytes, poster_hash, preview_hash, duration, width, height, fps, timeline_json, starred, pushed_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id, p.id, number, Number.isInteger(b.parent) ? b.parent : null, clampStr(b.message, 500), clampStr(b.prompt, 20000), clampStr(b.agent, 40),
      clampStr(b.engine, 30) ?? p.engine, manifestKey(id), Object.keys(files).length, sourceBytes,
      b.render?.h ?? null, clampStr(b.render?.path, 300), b.render ? Number(b.render.s) || null : null, b.poster?.h ?? null, b.preview?.h ?? null,
      b.render?.duration ?? null, b.render?.width ?? null, b.render?.height ?? null, b.render?.fps ?? null, JSON.stringify(timeline), b.starred ? 1 : 0, user.id, t,
    ),
  ];
  for (const part of chunk([...need], 20)) {
    stmts.push(
      c.env.DB.prepare(`INSERT OR IGNORE INTO version_blobs (version_id, hash, r2_key, size) VALUES ${part.map(() => "(?, ?, ?, ?)").join(", ")}`).bind(
        ...part.flatMap((h) => [id, h, found.get(h)!.r2_key, found.get(h)!.size]),
      ),
    );
  }
  const headNumber = await c.env.DB.prepare("SELECT MAX(number) AS n FROM versions WHERE project_id = ?").bind(p.id).first<{ n: number | null }>();
  const isHead = number > (headNumber?.n ?? 0);
  stmts.push(
    c.env.DB.prepare(
      `UPDATE projects SET version_count = version_count + 1, updated_at = ?, head_version_id = CASE WHEN ? THEN ? ELSE head_version_id END WHERE id = ?`,
    ).bind(now(), isHead ? 1 : 0, id, p.id),
  );
  await c.env.DB.batch(stmts);

  let resolved: string[] = [];
  const ids = (b.resolves ?? []).filter((x) => typeof x === "string").slice(0, 200);
  if (ids.length) {
    const r = await c.env.DB.prepare(
      `UPDATE comments SET status = 'resolved', resolved_in_version_id = ? WHERE project_id = ? AND status = 'open' AND id IN (${ids.map(() => "?").join(",")}) RETURNING id`,
    )
      .bind(id, p.id, ...ids)
      .all<{ id: string }>();
    resolved = r.results.map((x) => x.id);
  }
  const pruned = await pruneRenders(c.env, p, user);
  return c.json({ version: { id, number }, url: `${new URL(c.req.url).origin}/${p.handle}/${p.slug}/v/${number}`, pruned, resolved }, 201);
});

api.post("/projects/:id/fork", async (c) => {
  const user = requireUser(c);
  const src = readable(await projectById(c.env, c.req.param("id")), user);
  const b = await body<{ number?: number }>(c).catch(() => ({}) as { number?: number });
  const v = b.number ? await versionByNumber(c.env, src.id, Number(b.number)) : (await versionsOf(c.env, src.id))[0];
  if (!v) throw notFound("Nothing to fork yet.");
  const p = await forkProject(c.env, user, src, v);
  return c.json({ project: projectJson(p, 1), url: `/${p.handle}/${p.slug}` }, 201);
});

api.get("/projects/:id/feedback", async (c) => {
  const user = c.get("user");
  const p = readable(await projectById(c.env, c.req.param("id")), user);
  const all = c.req.query("status") === "all";
  const r = await c.env.DB.prepare(
    `SELECT cm.*, u.handle, u.avatar_url, v.number AS version_number, v.timeline_json, v.fps
     FROM comments cm JOIN users u ON u.id = cm.user_id JOIN versions v ON v.id = cm.version_id
     WHERE cm.project_id = ? ${all ? "" : "AND cm.status = 'open'"} ORDER BY v.number DESC, cm.t ASC LIMIT 500`,
  )
    .bind(p.id)
    .all<CommentRow & { version_number: number; timeline_json: string | null; fps: number | null }>();
  return c.json({
    project: projectJson(p),
    comments: r.results.map((cm) => {
      const where = sceneAt(timelineOf({ timeline_json: cm.timeline_json } as VersionRow), cm.t) ?? (cm.fps ? { frame: Math.round(cm.t * cm.fps), scene: null, file: null } : null);
      return { ...commentJson(cm), versionNumber: cm.version_number, where };
    }),
  });
});

// â”€â”€ Reading a version's files â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
async function readableVersion(c: Ctx, versionId: string) {
  const vp = await versionWithProject(c.env, versionId);
  if (!vp || !canRead(vp.p, c.get("user"))) throw notFound("No such version.");
  return vp;
}

api.get("/v/:vid/manifest", async (c) => {
  const { v } = await readableVersion(c, c.req.param("vid"));
  return c.json({ files: await readManifest(c.env, v) });
});

api.get("/v/:vid/blob/:hash", async (c) => {
  const { v, p } = await readableVersion(c, c.req.param("vid"));
  const row = await c.env.DB.prepare("SELECT r2_key FROM version_blobs WHERE version_id = ? AND hash = ?")
    .bind(v.id, c.req.param("hash"))
    .first<{ r2_key: string }>();
  if (!row) throw notFound("That object isn't part of this version.");
  return serveObject(c, row.r2_key, { isPublic: p.visibility === "public", contentType: "application/octet-stream" });
});

api.get("/v/:vid/file", async (c) => {
  const { v, p } = await readableVersion(c, c.req.param("vid"));
  const path = c.req.query("path") ?? "";
  const files = await readManifest(c.env, v);
  const f = files[path];
  if (!f) throw notFound("No such file in this version.");
  const row = await c.env.DB.prepare("SELECT r2_key FROM version_blobs WHERE version_id = ? AND hash = ?").bind(v.id, f.h).first<{ r2_key: string }>();
  if (!row) throw notFound();
  return serveObject(c, row.r2_key, { isPublic: p.visibility === "public", filename: path.split("/").pop() });
});

api.get("/v/:a/diff/:b", async (c) => {
  const A = await readableVersion(c, c.req.param("a"));
  const B = await readableVersion(c, c.req.param("b"));
  const [ma, mb] = await Promise.all([readManifest(c.env, A.v), readManifest(c.env, B.v)]);
  return c.json(diffManifests(ma, mb));
});

export function diffManifests(a: Manifest, b: Manifest) {
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  for (const k of Object.keys(b)) {
    if (!(k in a)) added.push(k);
    else if (a[k].h !== b[k].h) changed.push(k);
  }
  for (const k of Object.keys(a)) if (!(k in b)) removed.push(k);
  return { added, removed, changed, sizes: Object.fromEntries([...added, ...removed, ...changed].map((k) => [k, [a[k]?.s ?? null, b[k]?.s ?? null]])) };
}

api.post("/v/:vid/star", async (c) => {
  const user = requireUser(c);
  const vp = await versionWithProject(c.env, c.req.param("vid"));
  if (!vp || !canWrite(vp.p, user)) throw notFound();
  await c.env.DB.prepare("UPDATE versions SET starred = 1 - starred WHERE id = ?").bind(vp.v.id).run();
  return c.json({ starred: !vp.v.starred });
});

// â”€â”€ Comments â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
type CommentRow = {
  id: string; project_id: string; version_id: string; user_id: string; t: number; x: number | null; y: number | null;
  body: string; status: string; resolved_in_version_id: string | null; created_at: number; handle: string; avatar_url: string | null;
};

function commentJson(cm: CommentRow) {
  return {
    id: cm.id,
    versionId: cm.version_id,
    t: cm.t,
    x: cm.x,
    y: cm.y,
    body: cm.body,
    status: cm.status,
    resolvedInVersionId: cm.resolved_in_version_id,
    author: { handle: cm.handle, avatarUrl: cm.avatar_url },
    createdAt: new Date(cm.created_at).toISOString(),
  };
}

export async function commentsFor(env: AppEnv["Bindings"], versionId: string) {
  const r = await env.DB.prepare(
    `SELECT cm.*, u.handle, u.avatar_url FROM comments cm JOIN users u ON u.id = cm.user_id WHERE cm.version_id = ? ORDER BY cm.t ASC, cm.created_at ASC`,
  )
    .bind(versionId)
    .all<CommentRow>();
  return r.results.map(commentJson);
}

api.get("/v/:vid/comments", async (c) => {
  const { v } = await readableVersion(c, c.req.param("vid"));
  return c.json({ comments: await commentsFor(c.env, v.id) });
});

api.post("/v/:vid/comments", async (c) => {
  const user = requireUser(c);
  const { v, p } = await readableVersion(c, c.req.param("vid"));
  const b = await body<{ t?: number; x?: number | null; y?: number | null; body?: string }>(c);
  const text = clampStr(b.body, 4000);
  const t = Number(b.t);
  if (!text) throw badRequest("Write something.");
  if (!Number.isFinite(t) || t < 0) throw badRequest("Bad timestamp.");
  const unit = (n: unknown) => (typeof n === "number" && n >= 0 && n <= 1 ? Math.round(n * 1000) / 1000 : null);
  const id = rid("c", 10);
  await c.env.DB.prepare("INSERT INTO comments (id, project_id, version_id, user_id, t, x, y, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, p.id, v.id, user.id, Math.round(t * 1000) / 1000, unit(b.x), unit(b.y), text, now())
    .run();
  const row = await c.env.DB.prepare("SELECT cm.*, u.handle, u.avatar_url FROM comments cm JOIN users u ON u.id = cm.user_id WHERE cm.id = ?")
    .bind(id)
    .first<CommentRow>();
  return c.json({ comment: { ...commentJson(row!), where: sceneAt(timelineOf(v), t) } }, 201);
});

async function editableComment(c: Ctx, id: string) {
  const user = requireUser(c);
  const cm = await c.env.DB.prepare("SELECT * FROM comments WHERE id = ?").bind(id).first<CommentRow>();
  if (!cm) throw notFound("No such comment.");
  const p = await projectById(c.env, cm.project_id);
  if (!p || (cm.user_id !== user.id && p.owner_id !== user.id)) throw forbidden("Only the author or the project owner can change this comment.");
  return cm;
}

api.patch("/comments/:id", async (c) => {
  const cm = await editableComment(c, c.req.param("id"));
  const b = await body<{ status?: string }>(c);
  const status = b.status === "open" ? "open" : "resolved";
  await c.env.DB.prepare("UPDATE comments SET status = ?, resolved_in_version_id = CASE WHEN ? = 'open' THEN NULL ELSE resolved_in_version_id END WHERE id = ?")
    .bind(status, status, cm.id)
    .run();
  return c.json({ ok: true, status });
});

api.delete("/comments/:id", async (c) => {
  const cm = await editableComment(c, c.req.param("id"));
  await c.env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(cm.id).run();
  return c.json({ ok: true });
});

// â”€â”€ Media for the player â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export const media = new Hono<AppEnv>();

media.get("/:vid/:kind", async (c) => {
  const vp = await versionWithProject(c.env, c.req.param("vid"));
  if (!vp || !canRead(vp.p, c.get("user"))) return c.json({ error: "Not found." }, 404);
  const { v, p } = vp;
  const kind = c.req.param("kind").replace(/\.\w+$/, "");
  const hash =
    kind === "poster" ? v.poster_hash
    : kind === "preview" ? v.preview_hash
    : kind === "render" ? (v.render_pruned ? null : v.render_hash)
    : kind === "best" ? (v.render_hash && !v.render_pruned ? v.render_hash : v.preview_hash)
    : null;
  if (!hash) return c.json({ error: kind === "render" && v.render_pruned ? "This render was pruned; the preview and source remain." : "Not available." }, 404);
  const row = await c.env.DB.prepare("SELECT r2_key FROM version_blobs WHERE version_id = ? AND hash = ?").bind(v.id, hash).first<{ r2_key: string }>();
  if (!row) return c.json({ error: "Not found." }, 404);
  const contentType = kind === "poster" ? "image/jpeg" : v.render_path?.endsWith(".webm") && hash === v.render_hash ? "video/webm" : "video/mp4";
  return serveObject(c, row.r2_key, { isPublic: p.visibility === "public", contentType });
});
