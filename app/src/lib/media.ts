import type { Context } from "hono";
import type { AppEnv } from "../types";

// Stream an R2 object with HTTP Range support, so <video> can seek without downloading everything.
export async function serveObject(
  c: Context<AppEnv>,
  key: string,
  opts: { contentType?: string; isPublic: boolean; filename?: string; immutable?: boolean },
) {
  const rangeHeader = c.req.header("range");
  const obj = await c.env.BUCKET.get(key, rangeHeader ? { range: c.req.raw.headers } : undefined);
  if (!obj) return c.json({ error: "Not found." }, 404);
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  if (opts.contentType) headers.set("content-type", opts.contentType);
  if (!headers.get("content-type")) headers.set("content-type", "application/octet-stream");
  headers.set("etag", obj.httpEtag);
  headers.set("accept-ranges", "bytes");
  headers.set("x-content-type-options", "nosniff");
  headers.set(
    "cache-control",
    opts.isPublic ? (opts.immutable === false ? "public, max-age=300" : "public, max-age=31536000, immutable") : "private, max-age=3600",
  );
  if (opts.filename) headers.set("content-disposition", `inline; filename="${opts.filename.replace(/"/g, "")}"`);
  // Files from a project's source are served as plain text/images only: never as live HTML on our origin.
  const ct = headers.get("content-type") || "";
  if (/html|javascript|svg|xml/i.test(ct) && !opts.contentType) headers.set("content-type", "text/plain; charset=utf-8");
  if (/svg/i.test(ct)) headers.set("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");

  const body = (obj as R2ObjectBody).body;
  if (rangeHeader && obj.range) {
    const r = obj.range as { offset?: number; length?: number; suffix?: number };
    const size = obj.size;
    const offset = r.suffix != null ? size - r.suffix : (r.offset ?? 0);
    const length = r.suffix != null ? r.suffix : (r.length ?? size - offset);
    headers.set("content-range", `bytes ${offset}-${offset + length - 1}/${size}`);
    headers.set("content-length", String(length));
    return new Response(body, { status: 206, headers });
  }
  headers.set("content-length", String(obj.size));
  return new Response(body, { status: 200, headers });
}
