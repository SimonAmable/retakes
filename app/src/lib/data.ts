import type { Context } from "hono";
import type { AppEnv, Bindings, Manifest, ProjectRow, Scene, User, VersionRow } from "../types";
import { planFor } from "./plans";
import { chunk, notFound, now, rid, slugify } from "./util";

export const blobKey = (ownerId: string, hash: string) => `b/${ownerId}/${hash}`;
export const manifestKey = (versionId: string) => `m/${versionId}.json`;

const PROJECT_COLS = `p.*, u.handle, u.avatar_url`;

export async function projectByHandle(env: Bindings, handle: string, slug: string) {
  return env.DB.prepare(`SELECT ${PROJECT_COLS} FROM projects p JOIN users u ON u.id = p.owner_id WHERE u.handle = ? AND p.slug = ?`)
    .bind(handle, slug)
    .first<ProjectRow>();
}

export async function projectById(env: Bindings, id: string) {
  return env.DB.prepare(`SELECT ${PROJECT_COLS} FROM projects p JOIN users u ON u.id = p.owner_id WHERE p.id = ?`).bind(id).first<ProjectRow>();
}

export const canRead = (p: ProjectRow, user: User | null) => p.visibility === "public" || p.owner_id === user?.id;
export const canWrite = (p: ProjectRow, user: User | null) => !!user && p.owner_id === user.id;

export function readable(p: ProjectRow | null, user: User | null): ProjectRow {
  // Private projects look exactly like missing ones to everyone but the owner.
  if (!p || !canRead(p, user)) throw notFound("No such project.");
  return p;
}

export async function versionsOf(env: Bindings, projectId: string) {
  const r = await env.DB.prepare("SELECT * FROM versions WHERE project_id = ? ORDER BY number DESC").bind(projectId).all<VersionRow>();
  return r.results;
}

export async function versionByNumber(env: Bindings, projectId: string, n: number) {
  return env.DB.prepare("SELECT * FROM versions WHERE project_id = ? AND number = ?").bind(projectId, n).first<VersionRow>();
}

export async function versionWithProject(env: Bindings, versionId: string) {
  const v = await env.DB.prepare("SELECT * FROM versions WHERE id = ?").bind(versionId).first<VersionRow>();
  if (!v) return null;
  const p = await projectById(env, v.project_id);
  return p ? { v, p } : null;
}

export async function readManifest(env: Bindings, v: VersionRow): Promise<Manifest> {
  const obj = await env.BUCKET.get(v.manifest_key);
  return obj ? ((await obj.json()) as Manifest) : {};
}

export function timelineOf(v: VersionRow): Scene[] {
  try {
    return v.timeline_json ? (JSON.parse(v.timeline_json) as Scene[]) : [];
  } catch {
    return [];
  }
}

export function sceneAt(timeline: Scene[], t: number) {
  const s = timeline.find((x) => t >= x.start && t < x.start + x.duration);
  return s ? { scene: s.id, file: s.file, local: Math.round((t - s.start) * 1000) / 1000 } : null;
}

export function versionJson(v: VersionRow) {
  return {
    id: v.id,
    number: v.number,
    parent: v.parent_number,
    message: v.message,
    prompt: v.prompt,
    agent: v.agent,
    engine: v.engine,
    fileCount: v.file_count,
    sourceBytes: v.source_bytes,
    render: v.render_hash
      ? { hash: v.render_hash, path: v.render_path, bytes: v.render_bytes, duration: v.duration, width: v.width, height: v.height, fps: v.fps }
      : null,
    renderPruned: !!v.render_pruned,
    hasPreview: !!v.preview_hash,
    hasPoster: !!v.poster_hash,
    posterHash: v.poster_hash,
    previewHash: v.preview_hash,
    timeline: timelineOf(v),
    starred: !!v.starred,
    createdAt: v.created_at,
  };
}

export function projectJson(p: ProjectRow, headNumber: number | null = null) {
  return {
    id: p.id,
    handle: p.handle,
    slug: p.slug,
    title: p.title,
    description: p.description,
    engine: p.engine,
    visibility: p.visibility,
    versionCount: p.version_count,
    forkCount: p.fork_count,
    remixCount: p.remix_count,
    forkKind: p.fork_kind,
    headVersionId: p.head_version_id,
    headNumber,
    updatedAt: p.updated_at,
  };
}

// Where each hash can be read from for a new version in this project: the pusher's own
// objects, objects already in this project, or objects of the version it was forked from.
export async function resolveHashes(env: Bindings, userId: string, project: ProjectRow, hashes: string[]) {
  const found = new Map<string, { r2_key: string; size: number }>();
  for (const part of chunk([...new Set(hashes)], 90)) {
    const q = part.map(() => "?").join(",");
    const own = await env.DB.prepare(`SELECT hash, r2_key, size FROM blobs WHERE owner_id = ? AND hash IN (${q})`)
      .bind(userId, ...part)
      .all<{ hash: string; r2_key: string; size: number }>();
    for (const r of own.results) found.set(r.hash, r);
    const rest = part.filter((h) => !found.has(h));
    if (!rest.length) continue;
    const q2 = rest.map(() => "?").join(",");
    const fromProject = await env.DB.prepare(
      `SELECT vb.hash, vb.r2_key, vb.size FROM version_blobs vb JOIN versions v ON v.id = vb.version_id
       WHERE (v.project_id = ? OR v.id = ?) AND vb.hash IN (${q2})`,
    )
      .bind(project.id, project.forked_from_version_id ?? "", ...rest)
      .all<{ hash: string; r2_key: string; size: number }>();
    for (const r of fromProject.results) if (!found.has(r.hash)) found.set(r.hash, r);
  }
  return found;
}

// Free tier: keep full-quality renders for the newest N versions (plus starred ones); older
// versions keep their preview and source. An object is deleted only when nothing else uses it.
export async function pruneRenders(env: Bindings, project: ProjectRow, owner: Pick<User, "plan">) {
  const plan = planFor(env, owner);
  if (plan.keepFullRenders == null) return [] as number[];
  const old = await env.DB.prepare(
    `SELECT id, number, render_hash FROM versions
     WHERE project_id = ? AND render_hash IS NOT NULL AND render_pruned = 0 AND starred = 0 AND preview_hash IS NOT NULL
     ORDER BY number DESC LIMIT -1 OFFSET ?`,
  )
    .bind(project.id, plan.keepFullRenders)
    .all<{ id: string; number: number; render_hash: string }>();
  const pruned: number[] = [];
  for (const v of old.results) {
    await env.DB.prepare("UPDATE versions SET render_pruned = 1 WHERE id = ?").bind(v.id).run();
    pruned.push(v.number);
    const ref = await env.DB.prepare("SELECT r2_key FROM version_blobs WHERE version_id = ? AND hash = ?")
      .bind(v.id, v.render_hash)
      .first<{ r2_key: string }>();
    if (!ref) continue;
    const stillUsed = await env.DB.prepare(
      `SELECT 1 FROM version_blobs vb JOIN versions x ON x.id = vb.version_id
       WHERE vb.r2_key = ? AND (x.render_pruned = 0 OR x.render_hash IS NOT vb.hash) LIMIT 1`,
    )
      .bind(ref.r2_key)
      .first();
    if (stillUsed) continue;
    await env.BUCKET.delete(ref.r2_key);
    const blob = await env.DB.prepare("DELETE FROM blobs WHERE r2_key = ? RETURNING owner_id, size").bind(ref.r2_key).first<{ owner_id: string; size: number }>();
    if (blob) await env.DB.prepare("UPDATE users SET storage_bytes = MAX(0, storage_bytes - ?) WHERE id = ?").bind(blob.size, blob.owner_id).run();
  }
  return pruned;
}

async function freeSlug(env: Bindings, ownerId: string, wanted: string) {
  const base = slugify(wanted);
  for (let i = 0; i < 100; i++) {
    const s = i ? `${base}-${i + 1}` : base;
    const taken = await env.DB.prepare("SELECT 1 FROM projects WHERE owner_id = ? AND slug = ?").bind(ownerId, s).first();
    if (!taken) return s;
  }
  return `${base}-${rid("x", 4).slice(2)}`;
}

export async function createProject(
  env: Bindings,
  owner: User,
  input: { slug: string; title: string; engine: string; visibility: "public" | "private"; description?: string | null; forkedFromVersionId?: string | null; forkKind?: string | null },
) {
  const id = rid("p");
  const slug = await freeSlug(env, owner.id, input.slug);
  const t = now();
  await env.DB.prepare(
    `INSERT INTO projects (id, owner_id, slug, title, description, engine, visibility, forked_from_version_id, fork_kind, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, owner.id, slug, input.title, input.description ?? null, input.engine, input.visibility, input.forkedFromVersionId ?? null, input.forkKind ?? null, t, t)
    .run();
  if (input.forkedFromVersionId) {
    const col = input.forkKind === "remix" ? "remix_count" : "fork_count";
    await env.DB.prepare(`UPDATE projects SET ${col} = ${col} + 1 WHERE id = (SELECT project_id FROM versions WHERE id = ?)`)
      .bind(input.forkedFromVersionId)
      .run();
  }
  return (await projectById(env, id))!;
}

// Server-side fork: a new project whose v1 points at the same objects. Nothing is copied in R2.
export async function forkProject(env: Bindings, user: User, src: ProjectRow, v: VersionRow) {
  const p = await createProject(env, user, {
    slug: src.slug,
    title: src.title,
    engine: src.engine,
    visibility: "private",
    description: src.description,
    forkedFromVersionId: v.id,
    forkKind: "fork",
  });
  const nid = rid("v");
  const t = now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO versions (id, project_id, number, parent_number, message, prompt, agent, engine, manifest_key, file_count, source_bytes,
        render_hash, render_path, render_bytes, render_pruned, poster_hash, preview_hash, duration, width, height, fps, timeline_json, pushed_by, created_at)
       SELECT ?, ?, 1, NULL, ?, prompt, agent, engine, manifest_key, file_count, source_bytes,
        render_hash, render_path, render_bytes, render_pruned, poster_hash, preview_hash, duration, width, height, fps, timeline_json, ?, ?
       FROM versions WHERE id = ?`,
    ).bind(nid, p.id, `Forked from @${src.handle}/${src.slug} v${v.number}`, user.id, t, v.id),
    env.DB.prepare("INSERT INTO version_blobs (version_id, hash, r2_key, size) SELECT ?, hash, r2_key, size FROM version_blobs WHERE version_id = ?").bind(nid, v.id),
    env.DB.prepare("UPDATE projects SET head_version_id = ?, version_count = 1, updated_at = ? WHERE id = ?").bind(nid, t, p.id),
  ]);
  return p;
}

export function serveError(c: Context<AppEnv>, status: number, message: string) {
  return c.json({ error: message }, status as 400);
}

// ── Deleting ─────────────────────────────────────────────────────────────────
const marks = (n: number) => Array(n).fill("?").join(",");

// Remove stored files that no version reads any more, and give their size back to the uploader.
async function freeUnused(env: Bindings, keys: string[]) {
  for (const part of chunk(keys, 90)) {
    const r = await env.DB.prepare(
      `SELECT r2_key, owner_id, size FROM blobs WHERE r2_key IN (${marks(part.length)})
       AND NOT EXISTS (SELECT 1 FROM version_blobs vb WHERE vb.r2_key = blobs.r2_key)`,
    )
      .bind(...part)
      .all<{ r2_key: string; owner_id: string; size: number }>();
    if (!r.results.length) continue;
    await env.BUCKET.delete(r.results.map((b) => b.r2_key));
    await env.DB.batch(
      r.results.flatMap((b) => [
        env.DB.prepare("DELETE FROM blobs WHERE r2_key = ?").bind(b.r2_key),
        env.DB.prepare("UPDATE users SET storage_bytes = MAX(0, storage_bytes - ?) WHERE id = ?").bind(b.size, b.owner_id),
      ]),
    );
  }
}

// Delete a project, its versions and comments. Files a fork still uses are kept until nothing does.
export async function deleteProject(env: Bindings, p: Pick<ProjectRow, "id" | "forked_from_version_id" | "fork_kind">) {
  const vids = (await env.DB.prepare("SELECT id FROM versions WHERE project_id = ?").bind(p.id).all<{ id: string }>()).results.map((v) => v.id);
  const keys = new Set<string>();
  for (const part of chunk(vids, 90)) {
    const r = await env.DB.prepare(`SELECT DISTINCT r2_key FROM version_blobs WHERE version_id IN (${marks(part.length)})`)
      .bind(...part)
      .all<{ r2_key: string }>();
    for (const x of r.results) keys.add(x.r2_key);
    await env.DB.prepare(`DELETE FROM version_blobs WHERE version_id IN (${marks(part.length)})`).bind(...part).run();
  }
  const stmts = [
    env.DB.prepare("DELETE FROM comments WHERE project_id = ?").bind(p.id),
    env.DB.prepare("DELETE FROM versions WHERE project_id = ?").bind(p.id),
    env.DB.prepare("DELETE FROM projects WHERE id = ?").bind(p.id),
  ];
  if (p.forked_from_version_id) {
    const col = p.fork_kind === "remix" ? "remix_count" : "fork_count";
    stmts.push(
      env.DB.prepare(`UPDATE projects SET ${col} = MAX(0, ${col} - 1) WHERE id = (SELECT project_id FROM versions WHERE id = ?)`).bind(
        p.forked_from_version_id,
      ),
    );
  }
  await env.DB.batch(stmts);
  for (const part of chunk(vids.map(manifestKey), 1000)) await env.BUCKET.delete(part);
  await freeUnused(env, [...keys]);
}

// Delete an account and everything it owns.
export async function deleteAccount(env: Bindings, userId: string) {
  const projects = await env.DB.prepare("SELECT id, forked_from_version_id, fork_kind FROM projects WHERE owner_id = ?")
    .bind(userId)
    .all<Pick<ProjectRow, "id" | "forked_from_version_id" | "fork_kind">>();
  for (const p of projects.results) await deleteProject(env, p);
  // Uploads that never made it into a version.
  const left = await env.DB.prepare("SELECT r2_key FROM blobs WHERE owner_id = ?").bind(userId).all<{ r2_key: string }>();
  await freeUnused(env, left.results.map((b) => b.r2_key));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM comments WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM tokens WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM device_codes WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId),
  ]);
}
