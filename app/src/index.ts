import { Hono } from "hono";
import type { AppEnv } from "./types";
import { loadUser } from "./lib/auth";
import { HttpError } from "./lib/util";
import { html } from "./lib/html";
import { layout } from "./views/layout";
import { api, media } from "./routes/api";
import { auth } from "./routes/auth";
import { pages } from "./routes/pages";
import { agentFiles } from "./routes/agents";

const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  await next();
  c.header("x-frame-options", "SAMEORIGIN");
  c.header("referrer-policy", "strict-origin-when-cross-origin");
});
app.use("*", loadUser);

app.route("/api", api);
app.route("/media", media);
app.route("/", agentFiles);
app.route("/", auth);
app.route("/", pages);

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) return c.json({ error: "No such endpoint." }, 404);
  return c.html(layout({ title: "Not found", user: c.get("user") ?? null, env: c.env, body: html`<div class="narrow center-h"><h1>Not found</h1><p class="muted">Nothing lives here.</p></div>` }).value, 404);
});

app.onError((err, c) => {
  const status = err instanceof HttpError ? err.status : 500;
  if (status === 500) console.error(err);
  const message = status === 500 ? "Something broke on our side." : err.message;
  if (c.req.path.startsWith("/api/") || c.req.header("authorization")) return c.json({ error: message }, status as 500);
  return c.html(
    layout({ title: message, user: c.get("user") ?? null, env: c.env, body: html`<div class="narrow center-h"><h1>${status === 404 ? "Not found" : "Hmm."}</h1><p>${message}</p></div>` }).value,
    status as 500,
  );
});

export default app;
