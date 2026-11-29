import { Hono, type Context } from "hono";
import { htmlToMarkdown, wantsMarkdown } from "../lib/markdown";
import { llmsTxt } from "./agents";
import type { AppEnv, ProjectRow, VersionRow } from "../types";
import { html, jsonScript, raw } from "../lib/html";
import { createToken, destroySession, requireUser } from "../lib/auth";
import { PLANS, planFor, isSelfHosted } from "../lib/plans";
import { canWrite, deleteAccount, deleteProject, forkProject, projectByHandle, readManifest, readable, versionByNumber, versionJson, versionsOf, timelineOf } from "../lib/data";
import { commentsFor, diffManifests } from "./api";
import { REPO_URL, SITE_DESCRIPTION, agentChip, avatar, codeBlock, copyPromptButton, copyPromptPill, engineLabel, grid, icon, installPrompt, layout, shader, versionItem, visibilityChip } from "../views/layout";
import { AGENTS, agentMark, agentRow } from "../views/agents";
import { docShell, steps, type DocSection } from "../views/docshell";
import { operator, privacyPage, termsPage } from "../views/legal";
import { ownerExists, signInMethods } from "./auth";
import { HttpError, remoteFlag, ago, fmtTime, humanBytes, notFound, now, RESERVED } from "../lib/util";

export const pages = new Hono<AppEnv>();

const page = (c: Context<AppEnv>, opts: Omit<Parameters<typeof layout>[0], "user" | "env">, status = 200) =>
  c.html(layout({ ...opts, user: c.get("user"), env: c.env, origin: new URL(c.req.url).origin }).value, status as 200);

// A project's cover is its newest version that has a poster (a version can be source-only).
const GALLERY_SQL = `SELECT p.*, u.handle, u.avatar_url, cv.id AS cover_id, cv.duration AS head_duration, cv.poster_hash AS head_poster
  FROM projects p JOIN users u ON u.id = p.owner_id
  LEFT JOIN versions cv ON cv.id = (SELECT id FROM versions WHERE project_id = p.id AND poster_hash IS NOT NULL ORDER BY number DESC LIMIT 1)`;

async function gallery(c: Context<AppEnv>, where: string, binds: unknown[], limit = 24, offset = 0) {
  const r = await c.env.DB.prepare(`${GALLERY_SQL} WHERE ${where} ORDER BY p.updated_at DESC LIMIT ? OFFSET ?`)
    .bind(...binds, limit, offset)
    .all<ProjectRow>();
  return r.results;
}

// ── Home, explore, docs, pricing ─────────────────────────────────────────────
// A drawn mock of a project page (no real media, so it works on a fresh server).
function appMock(origin: string) {
  const host = new URL(origin).host;
  const vers = [
    [4, "logo lands on the beat", true],
    [3, "tighter intro, new type", false],
    [2, "green shader look", false],
    [1, "first cut", false],
  ] as const;
  return html`<div class="window" aria-hidden="true">
  <div class="wbar"><span class="dots"><i></i><i></i><i></i></span><span class="url">${icon("lock", 11)} ${host}/you/launch-ad</span><span class="wbar-r"></span></div>
  <div class="wapp">
    <aside class="wside">
      <div class="ws-row">${icon("info", 13)} About</div>
      <div class="ws-row">${icon("file", 13)} Files <span class="grow"></span><small>42</small></div>
      <div class="ws-h">Versions</div>
      ${vers.map(([n, msg, on]) => html`<div class="ws-v${on ? " on" : ""}"><span class="ws-thumb">${shader("aurora", n, "cover")}</span><span class="ws-t"><b>Version ${n}${on ? html` <em>Latest</em>` : ""}</b><small>${msg}</small></span></div>`)}
    </aside>
    <div class="wmain">
      <div class="wm-h"><b>Version 4</b><span class="latest">Latest</span><span class="muted">by Claude Code · 2m ago</span></div>
      <div class="wm-frame">${shader("lumen", 4, "cover")}
        <div class="wm-scene"><span class="wm-kicker">Introducing</span><span class="wm-big">Ship the cut.</span><span class="wm-logo"></span></div>
        <span class="wm-pin"><span>1</span></span>
        <div class="wm-note"><div class="wm-note-h"><b>@you</b><code>0:07.12</code><span>s03-logo.html @ 1.20s</span></div><p>Logo lands a beat late. Pull it 4 frames earlier.</p></div>
      </div>
      <div class="wm-scrub">
        <div class="wm-scenes"><span style="width:18%">s01</span><span style="width:22%">s02</span><span class="on" style="width:20%">s03-logo</span><span style="width:24%">s04</span><span style="width:16%">s05</span></div>
        <div class="wm-track"><span class="wm-fill"></span><span class="wm-mark"></span></div>
      </div>
    </div>
  </div>
</div>`;
}

function featureArt(kind: string) {
  switch (kind) {
    case "versions":
      return html`<div class="fa fa-versions">${shader("silk", 1, "cover", 0.55)}<p class="fa-quote">"cut the pause before the logo"</p><div class="fa-chips">${[1, 2, 3, 4, 5, 6].map((n) => html`<span class="${n === 6 ? "on" : ""}">V${n}</span>`)}</div></div>`;
    case "back":
      return html`<div class="fa fa-back">${shader("caustics", 1, "cover", 0.5)}<div class="fa-line">${[1, 2, 3, 4, 5].map((n) => html`<span class="${n === 3 ? "on" : n > 3 ? "dim" : ""}">V${n}</span>`)}</div><code>retake checkout 3</code></div>`;
    case "compare":
      return html`<div class="fa fa-compare">${shader("ember", 1, "cover", 0.4)}<div class="fa-two"><span class="fa-f">${shader("aurora", 3, "cover")}<i>V3</i></span><span class="fa-f">${shader("aurora", 4, "cover")}<i>V4</i></span></div></div>`;
    case "mark":
      return html`<div class="fa fa-mark">${shader("silk", 3, "cover", 0.45)}<span class="fa-frame">${shader("aurora", 4, "cover")}<span class="fa-pin"></span><span class="fa-box"></span></span><code>$ retake feedback<br><span>s03-logo.html @ 1.20s · "4 frames earlier"</span></code></div>`;
    case "watch":
      return html`<div class="fa fa-watch">${shader("bands", 2, "cover")}<code class="fa-cmd">$ retake watch launch.mp4</code></div>`;
    case "remix":
      return html`<div class="fa fa-remix">${shader("caustics", 2, "cover", 0.45)}<span class="node">@studio/launch-ad</span><span class="branch"></span><span class="nodes"><span class="node you">you/launch-ad <em>fork</em></span><span class="node you">you/my-product <em>remix</em></span></span></div>`;
  }
  return html``;
}

pages.get("/", async (c) => {
  c.header("vary", "accept");
  if (wantsMarkdown(c.req.header("accept"))) return c.body(llmsTxt(new URL(c.req.url).origin), 200, { "content-type": "text/markdown; charset=utf-8" });
  const recent = await gallery(c, "p.visibility = 'public' AND p.version_count > 0", [], 8);
  const brand = "Retakes";
  const origin = new URL(c.req.url).origin;
  const features: [string, string, string, string][] = [
    ["versions", "history", "Every take saved, with its prompt", "Each time your agent renders, the source, the video and the words you asked for become one version."],
    ["back", "layers", "Go back to any version", "One change too far? Open any earlier take, or check its source out and carry on from there."],
    ["compare", "compare", "Compare side by side", "Two versions in sync, or a wipe across one frame. Keep the better one."],
    ["mark", "pin", "Mark the frame, your agent fixes it", "Click the spot that's wrong. Your agent gets the note mapped to the scene file, with a boxed still, and closes it when it's fixed."],
    ["watch", "wave", "Agents that can watch", "retake watch turns any video into images an agent can read: shots, cuts, motion, beats. All local, no API keys."],
    ["remix", "fork", "Fork or remix what's shared", "Any public video can be forked as-is, or remixed: your agent gets the reference, its source and a brief."],
  ];
  return page(c, {
    page: "home",
    canonicalPath: "/",
    markdown: "/llms.txt",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "Retakes",
      applicationCategory: "MultimediaApplication",
      operatingSystem: "macOS, Windows, Linux (Node.js 20+)",
      description: SITE_DESCRIPTION,
      url: new URL(c.req.url).origin + "/",
      downloadUrl: "https://www.npmjs.com/package/retakes-cli",
      codeRepository: REPO_URL,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    },
    body: html`
<section class="hero">
  <a class="pill" href="/docs">${icon("sparkle", 13)} Free for personal use · works with any video engine</a>
  <h1>Version control for<br>agent-made video</h1>
  <p class="lede">Keep every video you make with AI: each render, its source and the prompt behind it, private until you share it.</p>
  <div class="hero-cta">${copyPromptButton(origin, brand)}</div>
  <p class="hint">Paste it into Claude Code, Codex, Cursor or any agent.</p>
  <div class="agents">${agentRow(true)}</div>
  <div class="feats">
    <span>${icon("history")} Version control</span><span>${icon("message")} Every prompt saved</span><span>${icon("pin")} Frame comments</span>
    <span>${icon("fork")} Fork and remix</span><span>${icon("eye")} Video understanding</span><span>${icon("lock")} Private by default</span>
  </div>
</section>
<section class="showcase">${appMock(origin)}<p class="caption">A project page: every version on the left, notes pinned to the frame.</p></section>

<section class="fgrid-wrap">
  <h2 class="sec-h">What ${brand} does for you</h2>
  <div class="fgrid">${features.map(([art, ic, t, d]) => html`<article class="fcard">${featureArt(art)}<h3>${icon(ic)} ${t}</h3><p>${d}</p></article>`)}</div>
</section>

<section class="private-band">
  <span class="pb-ic">${icon("lock", 22)}</span>
  <div><h2>Private until you share it</h2><p>Everything you push is visible only to you. When a cut is ready, press <b>Make public</b> on its page or run <code>retake push --public</code>. Public projects show up in Explore, where others can fork and remix them.</p></div>
</section>

${recent.length
  ? html`<section class="recent"><div class="row-h"><h2 class="sec-h">Shared recently</h2><a href="/explore">Explore all ${icon("arrow", 14)}</a></div>${grid(recent, "")}</section>`
  : ""}

<section class="final">
  <h2>Start your first video</h2>
  <div class="prompt-box"><p>${installPrompt(origin, brand)}</p></div>
  ${copyPromptPill(origin, brand)}
  <p class="hint">Prefer the terminal? <code>npm i -g retakes-cli && retake skill install</code></p>
</section>

<section class="selfhost">
  <span class="pb-ic">${icon("server", 20)}</span>
  <div><h3>Run your own</h3><p>${brand} is one Cloudflare Worker with D1 and R2. Deploy it in one click for personal use and point the CLI at it with <code>retake login --remote https://your.domain</code>.</p></div>
  <a class="btn ghost" href="/docs#self-host">Self-hosting guide</a>
</section>`,
  });
});

pages.get("/explore", async (c) => {
  const pageNo = Math.max(1, Number(c.req.query("page")) || 1);
  const engine = c.req.query("engine");
  const where = `p.visibility = 'public' AND p.version_count > 0${engine ? " AND p.engine = ?" : ""}`;
  const list = await gallery(c, where, engine ? [engine] : [], 24, (pageNo - 1) * 24);
  const tab = (id: string | null, label: string) =>
    html`<a class="tab${(engine ?? null) === id ? " on" : ""}" href="/explore${id ? `?engine=${id}` : ""}">${label}</a>`;
  return page(c, {
    title: "Explore",
    page: "explore",
    canonicalPath: "/explore",
    description: "Public AI-made videos on Retakes, with every version, its source and the prompt behind it. Fork one as-is, or remix it into your own.",
    body: html`<div class="page-h"><h1>Explore</h1><p class="lede">Videos people chose to share. Fork one as-is, or remix it into your own.</p></div>
      <div class="tabs">${tab(null, "All")}${tab("hyperframes", "HyperFrames")}${tab("remotion", "Remotion")}${tab("generic", "Other")}</div>
      ${grid(list, "No public projects here yet.")}
      <div class="pager">${pageNo > 1 ? html`<a class="btn ghost sm" href="?page=${pageNo - 1}${engine ? `&engine=${engine}` : ""}">Newer</a>` : ""}
      ${list.length === 24 ? html`<a class="btn ghost sm" href="?page=${pageNo + 1}${engine ? `&engine=${engine}` : ""}">Older</a>` : ""}</div>`,
  });
});

pages.get("/pricing", (c) => {
  if (isSelfHosted(c.env)) return c.redirect("/");
  const user = c.get("user");
  const card = (id: "free" | "pro") => {
    const p = PLANS[id];
    const current = user && planFor(c.env, user).id === id;
    return html`<div class="plan${id === "pro" ? " hi" : ""}">
      <h3>${p.label}${id === "pro" ? html` <span class="chip soon">Soon</span>` : ""}</h3>
      <div class="price">${p.priceMonthly ? html`$${p.priceMonthly}<small>/month</small>` : "Free"}</div>
      <ul>${p.points.map((x) => html`<li>${x}</li>`)}</ul>
      ${current
        ? html`<span class="btn ghost block disabled">Your plan</span>`
        : id === "pro"
          ? html`<span class="btn block disabled" title="Paid plans open soon. Everything in Free works today.">Coming soon</span>`
          : html`<a class="btn ghost block" href="/login">Start free</a>`}
    </div>`;
  };
  return page(c, {
    title: "Pricing",
    page: "pricing",
    canonicalPath: "/pricing",
    description: "Retakes is free for personal use, with private projects on every plan. Self-host it on your own Cloudflare account for no limits.",
    body: html`<div class="center-h"><h1>Pricing</h1><p class="lede">Source is tiny and every version can be re-rendered, so the free tier is generous. Projects are private on every plan. You pay for room, and for keeping every full-quality render.</p></div>
      <div class="plans">${card("free")}${card("pro")}
        <div class="plan"><h3>Self-hosted</h3><div class="price">Your Cloudflare bill</div><ul>${PLANS.selfhost.points.map((x) => html`<li>${x}</li>`)}</ul><a class="btn ghost block" href="/docs#self-host">Deploy your own</a></div>
      </div>`,
  });
});

pages.post("/billing/checkout", (c) => {
  requireUser(c);
  return page(
    c,
    {
      title: "Billing",
      body: html`<div class="narrow"><h1>Billing isn't switched on yet</h1><p>Paid plans are coming. Until then, ask the admin of this server to set your plan, or <a href="/docs#self-host">self-host</a> for no limits.</p></div>`,
    },
    501,
  );
});

const docsRoute = (c: Context<AppEnv>) => {
  const origin = new URL(c.req.url).origin;
  const brand = "Retakes";
  const remoteFlagStr = remoteFlag(origin);
  const how: Record<string, string> = { "claude-code": "Skill", codex: "Skill" };
  const sections: DocSection[] = [
    {
      id: "quickstart",
      title: "Quickstart",
      icon: "sparkle",
      body: html`<div class="dfeature">${shader("lumen", 5, "cover")}
  <div><b>The fast way</b><p>Copy this prompt into your agent. It installs the CLI and the skills, signs you in, and asks what to make.</p></div>
  ${copyPromptPill(origin, brand)}
</div>
<p class="dsub">Or by hand:</p>
${steps([
  ["Install the CLI", codeBlock("npm i -g retakes-cli")],
  ["Sign in", codeBlock(`retake login${remoteFlagStr}`)],
  ["Version a video folder", html`${codeBlock("retake init")}${codeBlock('retake save -m "first cut" --prompt "45s launch ad, green shader look"')}${codeBlock("retake push")}`],
])}
<p><code>save</code> snapshots every source file (content-addressed, so unchanged files cost nothing) and attaches the newest render from your engine's output folder. <code>push</code> uploads only what the server doesn't have yet, with a 540p preview and a poster made locally by ffmpeg.</p>`,
    },
    {
      id: "privacy",
      title: "Private by default",
      icon: "lock",
      body: html`<div class="dgrid two">
  <div class="dcard"><b>${icon("lock", 14)} Private</b><p>Every new project. Only you can see it, and its files are served only to you.</p><code>retake push --private</code></div>
  <div class="dcard"><b>${icon("globe", 14)} Public</b><p>Listed in Explore. Anyone can watch, fork and remix it.</p><code>retake push --public</code></div>
</div>
<p>Press <b>Make public</b> on a project page, or start a folder public with <code>retake init --public</code>.</p>`,
    },
    {
      id: "agents",
      title: "Agents",
      icon: "terminal",
      body: html`<p>Any agent that can run shell commands can use ${brand}. Claude Code and Codex get a skill installed; the others take the copy-paste prompt or an <code>AGENTS.md</code> block.</p>
<ul class="agent-grid">${AGENTS.map((a) => html`<li>${agentMark(a, 20)}<span><b>${a.name}</b><small>${how[a.id] ?? "Prompt or AGENTS.md"}</small></span></li>`)}</ul>
${codeBlock("retake skill install")}
<p>Installs the skill into <code>~/.claude/skills</code> and <code>~/.codex/skills</code>. From then on your agent saves after each render, writes down the prompt it was working from, and starts each revision with <code>retake feedback</code>. <code>retake skill agents-md</code> prints a block for repos that use <code>AGENTS.md</code>.</p>`,
    },
    {
      id: "watch",
      title: "Video understanding",
      icon: "eye",
      body: html`<p>Most agents read images well but can't play video. <code>retake watch</code> measures a video locally, with no API keys, and writes a watch pack the agent can read.</p>
${codeBlock("retake watch reference.mp4")}
<div class="dgrid three">
  <div class="dcard"><b>${icon("wave", 14)} Timeline</b><p>Motion, audio, beats and cuts in one strip, plus an overview sheet.</p></div>
  <div class="dcard"><b>${icon("layers", 14)} Shots</b><p>One strip per shot, every-frame bursts of transitions, a shot table with palettes.</p></div>
  <div class="dcard"><b>${icon("compare", 14)} Match</b><p><code>retake match</code> scores your render against a reference, shot by shot, and only re-checks what changed.</p></div>
</div>
<p><code>retake vdiff</code> shows which shots changed between your last two takes. The <b>retakes-recreate</b> skill ties it together: direction questions, cue sheet approval, build, match, fix.</p>`,
    },
    {
      id: "review",
      title: "Review loop",
      icon: "pin",
      body: steps([
        ["Mark the frame", html`Open the project, press <b>Comment</b>, click the spot that's wrong and say what should change.`],
        ["Your agent pulls the notes", html`<code>retake feedback</code> gives each note with its version, timestamp, scene file and local time (HyperFrames) or frame number (Remotion), and a still with the region boxed.`],
        ["It fixes and closes them", html`It renders, then runs <code>retake save -m "…" --resolves c_abc,c_def</code> and <code>retake push</code>. The notes close themselves.`],
      ]),
    },
    {
      id: "commands",
      title: "Commands",
      icon: "terminal",
      body: html`<div class="tbl-wrap"><table class="tbl">
<tr><td><code>init [dir] [--public]</code></td><td>Start versioning a folder. Detects HyperFrames or Remotion, or treats it as any folder.</td></tr>
<tr><td><code>save -m "…" [--prompt "…"]</code></td><td>Snapshot source and the newest render. <code>--render file</code> picks one; <code>--amend</code> attaches a render to the last unpushed version.</td></tr>
<tr><td><code>log</code> · <code>status</code> · <code>diff [a] [b] --patch</code></td><td>History, what changed, line diffs between versions.</td></tr>
<tr><td><code>checkout &lt;n&gt;</code></td><td>Put a version's source back. The next save branches from it.</td></tr>
<tr><td><code>push [--public|--private]</code></td><td>Upload new versions. Projects stay private unless you pass <code>--public</code>.</td></tr>
<tr><td><code>feedback</code></td><td>Open frame comments, mapped to the source, with marked stills.</td></tr>
<tr><td><code>fork handle/slug[@n]</code></td><td>Copy a public project to build on.</td></tr>
<tr><td><code>remix handle/slug[@n]</code></td><td>New project in another video's style: the reference, its source, a watch pack and a brief.</td></tr>
<tr><td><code>watch &lt;video&gt;</code></td><td>Watch pack: timeline, overview, shot strips, bursts, beats, cue sheet.</td></tr>
<tr><td><code>match &lt;reference&gt;</code> · <code>vdiff</code></td><td>Shot-by-shot score against a reference; what changed between takes.</td></tr>
</table></div>`,
    },
    {
      id: "engines",
      title: "Engines",
      icon: "layers",
      body: html`<div class="dgrid three">
  <div class="dcard art">${shader("aurora", 6, "cover", 0.55)}<b>HyperFrames</b><p>Scenes are read from <code>index.html</code>, so a comment points at <code>s08-features.html @ 2.12s</code>.</p></div>
  <div class="dcard art">${shader("ember", 2, "cover", 0.45)}<b>Remotion</b><p>Comments carry the frame number of the composition.</p></div>
  <div class="dcard art">${shader("caustics", 5, "cover", 0.5)}<b>Anything else</b><p>ffmpeg scripts, footage edits, other tools: versions, compare and comments all work, just without a scene map.</p></div>
</div>
<p>Each adapter is about 40 lines in <code>packages/cli/src/adapters</code>.</p>`,
    },
    {
      id: "self-host",
      title: "Self-hosting",
      icon: "server",
      body: html`<p>${brand} is one Cloudflare Worker with a D1 database and an R2 bucket. R2 doesn't charge for downloads, which is what makes hosting video cheap.</p>
<p class="dnote">${icon("info", 14)} The code is under the <a href="https://polyformproject.org/licenses/noncommercial/1.0.0">PolyForm Noncommercial License</a>: free to run and change for personal and other noncommercial use. Reselling it or running it for a business needs a commercial licence.</p>
${steps([
  ["Deploy", html`Click <b>Deploy to Cloudflare</b> in the <a href="https://github.com/SimonAmable/retakes">README</a>. It copies the code into your GitHub account and creates the Worker, database and bucket. It asks for one thing: <code>OWNER_PASSWORD</code>, the password you'll sign in with.`],
  ["Sign in", html`Open your new <code>*.workers.dev</code> URL, pick your handle and enter that password. No OAuth app needed.`],
  ["Point the CLI at it", html`<code>retake login --remote https://your-worker.workers.dev</code>, then approve the code in the browser.`],
  ["Invite people (optional)", html`Create a Google OAuth client (callback <code>https://your.domain/auth/google/callback</code>), add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> as secrets, and list who may join in <code>ALLOWED_EMAILS</code> (comma-separated, or <code>*</code> for anyone). Other Google accounts are turned away, so strangers can't fill your bucket.`],
  ["Updates", html`Pull new commits into your copy of the repo; Cloudflare redeploys on every push and applies database changes on the way.`],
])}
<p class="muted">Settings live in the Cloudflare dashboard under your Worker → <b>Settings</b> → <b>Variables and secrets</b>. To publish privacy and terms pages for other people, set <code>OPERATOR_NAME</code>, <code>CONTACT_EMAIL</code> and <code>LEGAL_JURISDICTION</code>.</p>`,
    },
  ];
  // Agents get the same docs as Markdown: /docs.md, or /docs with Accept: text/markdown.
  if (c.req.path === "/docs.md" || wantsMarkdown(c.req.header("accept"))) {
    const md = [
      `# ${brand} docs`,
      `${brand} keeps every version of a video your agent makes: the source, the render and the prompt. It works with any engine; HyperFrames and Remotion get extra smarts.`,
      "The fastest start is to paste this prompt into your coding agent:",
      "```\n" + installPrompt(origin, brand) + "\n```",
      ...sections.map((s) => `## ${s.title}\n\n${htmlToMarkdown(s.body.value, origin)}`),
    ].join("\n\n");
    return c.body(md + "\n", 200, { "content-type": "text/markdown; charset=utf-8", vary: "accept" });
  }
  c.header("vary", "accept");
  return page(c, {
    title: "Docs",
    page: "docs",
    wide: true,
    canonicalPath: "/docs",
    markdown: "/docs.md",
    description: "How to use Retakes: install the retake CLI, save and push every render from Claude Code, Codex or any agent, compare versions, pull frame comments, fork, remix and self-host.",
    body: docShell({
      kicker: "Docs",
      title: `${brand} docs`,
      art: "lumen",
      seed: 3,
      lede: html`${brand} keeps every version of a video your agent makes: the source, the render and the prompt. It works with any engine; HyperFrames and Remotion get extra smarts.`,
      sections,
      aside: html`<div class="dtoc-cta"><p>Start in one paste</p>${copyPromptButton(origin, brand, "Copy prompt", "btn sm")}</div>`,
    }),
  });
};
pages.get("/docs", docsRoute);
pages.get("/docs.md", docsRoute);

pages.get("/privacy", (c) =>
  page(c, { title: "Privacy policy", page: "legal", canonicalPath: "/privacy", wide: true, body: privacyPage(operator(c.env)) }),
);

pages.get("/terms", (c) =>
  page(c, { title: "Terms of service", page: "legal", canonicalPath: "/terms", wide: true, body: termsPage(operator(c.env)) }),
);

// ── Login and CLI device approval ────────────────────────────────────────────
const LOGIN_ERRORS: Record<string, string> = {
  password: "That password isn't right.",
  signin: "That username, email or password isn't right.",
  handle: "Pick a username: letters, numbers and dashes, up to 39 characters.",
  "handle-taken": "That username is taken. Pick another.",
  email: "That email address doesn't look right.",
  "email-taken": "That email already has an account. Sign in instead.",
  "short-password": "Use a password of at least 8 characters.",
  "not-invited": "This server is private. Ask its owner to add your Google email to ALLOWED_EMAILS.",
  cancelled: "Sign-in was cancelled.",
};

const GOOGLE_G = raw(`<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`);

pages.get("/login", async (c) => {
  const next = c.req.query("next") ?? "/";
  const q = `next=${encodeURIComponent(next)}`;
  const m = signInMethods(c.env);
  const firstRun = m.password && !(await ownerExists(c.env));
  const signup = m.accounts && c.req.query("mode") === "signup";
  const err = LOGIN_ERRORS[c.req.query("error") ?? ""];
  const none = !m.google && !m.password && !m.accounts && !m.dev;
  const title = firstRun ? "Set up Retakes" : signup ? "Create your account" : "Sign in";
  const handleInput = (label: string, focus: boolean) =>
    html`<label>${label}<input name="handle" required autocomplete="username" maxlength="39" pattern="[A-Za-z0-9](?:[A-Za-z0-9\\-]{0,37}[A-Za-z0-9])?" title="Letters, numbers and dashes" placeholder="e.g. simon" ${focus ? "autofocus" : ""}></label>`;
  return page(c, {
    title,
    noindex: true,
    body: html`<div class="login">
      <h1>${title}</h1>
      ${firstRun ? html`<p class="muted">You're the first one here. Pick the handle for your project URLs and enter the owner password you set when you deployed.</p>` : ""}
      ${signup ? html`<p class="muted">Your username is in your project URLs, like <code>/you/launch-ad</code>.</p>` : ""}
      ${err ? html`<p class="login-err">${err}</p>` : ""}
      ${m.google ? html`<a class="btn ghost block google" href="/auth/google?${q}">${GOOGLE_G} Continue with Google</a>` : ""}
      ${m.google && (m.password || m.accounts) ? html`<div class="login-or"><span>or</span></div>` : ""}
      ${m.accounts && signup
        ? html`<form class="login-form" method="post" action="/auth/signup"><input type="hidden" name="next" value="${next}">
            ${handleInput("Username", !m.google)}
            <label>Email<input name="email" type="email" autocomplete="email" maxlength="254" placeholder="Optional, for account recovery"></label>
            <label>Password<input name="password" type="password" required minlength="8" maxlength="200" autocomplete="new-password" placeholder="At least 8 characters"></label>
            <button class="btn block">Create account</button>
            <p class="login-alt">Already have an account? <a href="/login?${q}">Sign in</a></p>
          </form>`
        : ""}
      ${m.accounts && !signup
        ? html`<form class="login-form" method="post" action="/auth/signin"><input type="hidden" name="next" value="${next}">
            <label>Username or email<input name="login" required autocomplete="username" ${m.google ? "" : "autofocus"}></label>
            <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
            <button class="btn block">Sign in</button>
            <p class="login-alt">New here? <a href="/login?mode=signup&${q}">Create an account</a></p>
          </form>`
        : ""}
      ${m.password
        ? html`<form class="login-form" method="post" action="/auth/password"><input type="hidden" name="next" value="${next}">
            ${firstRun ? handleInput("Handle", true) : ""}
            <label>${firstRun ? "Owner password" : "Password"}<input name="password" type="password" required autocomplete="current-password" ${firstRun ? "" : "autofocus"}></label>
            <button class="btn block">${firstRun ? "Create my account" : "Sign in"}</button>
          </form>`
        : ""}
      ${m.dev
        ? html`<form class="devlogin" method="post" action="/auth/dev"><input type="hidden" name="next" value="${next}">
            <label>Dev login (local only)<input name="handle" placeholder="handle" required pattern="[A-Za-z0-9\\-]+"></label><button class="btn ghost">Log in</button></form>`
        : ""}
      ${none
        ? html`<div class="notice"><b>No sign-in is set up on this server yet.</b>
            <p>Add an <code>OWNER_PASSWORD</code> secret in the Cloudflare dashboard (Workers &amp; Pages → your Worker → Settings → Variables and secrets), then reload this page. <a href="/docs#self-host">Self-hosting guide</a></p></div>`
        : ""}
    </div>`,
  });
});

pages.get("/device", async (c) => {
  const code = (c.req.query("code") ?? "").toUpperCase();
  const user = c.get("user");
  if (!user) return c.redirect(`/login?next=${encodeURIComponent(`/device?code=${code}`)}`);
  const row = code ? await c.env.DB.prepare("SELECT * FROM device_codes WHERE user_code = ? AND expires_at > ?").bind(code, now()).first<{ label: string | null; user_id: string | null }>() : null;
  return page(c, {
    title: "Connect the CLI",
    noindex: true,
    body: html`<div class="narrow center-h">
      <h1>Connect the CLI</h1>
      ${!row
        ? html`<p>That code has expired or doesn't exist. Run <code>retake login</code> again.</p>`
        : row.user_id
          ? html`<p>Done. Go back to your terminal.</p>`
          : html`<p>Give <b>${row.label ?? "the CLI"}</b> access to your account <b>@${user.handle}</b>?</p>
            <p class="bigcode">${code}</p><p class="muted">Check this matches the code in your terminal.</p>
            <form method="post" action="/device"><input type="hidden" name="code" value="${code}"><button class="btn block">Approve</button></form>`}
    </div>`,
  });
});

pages.post("/device", async (c) => {
  const user = requireUser(c);
  const form = await c.req.formData();
  const code = String(form.get("code") ?? "").toUpperCase();
  const row = await c.env.DB.prepare("SELECT * FROM device_codes WHERE user_code = ? AND expires_at > ? AND user_id IS NULL")
    .bind(code, now())
    .first<{ device_code: string; label: string | null }>();
  if (!row) return c.redirect(`/device?code=${code}`);
  const token = await createToken(c.env, user.id, row.label ?? "CLI");
  await c.env.DB.prepare("UPDATE device_codes SET user_id = ?, token = ? WHERE device_code = ?").bind(user.id, token, row.device_code).run();
  return c.redirect(`/device?code=${code}`);
});

// ── Settings ─────────────────────────────────────────────────────────────────
pages.get("/settings", async (c) => {
  const user = c.get("user");
  if (!user) return c.redirect("/login?next=/settings");
  const plan = planFor(c.env, user);
  const tokens = await c.env.DB.prepare("SELECT id, label, created_at, last_used_at FROM tokens WHERE user_id = ? ORDER BY created_at DESC")
    .bind(user.id)
    .all<{ id: string; label: string | null; created_at: number; last_used_at: number | null }>();
  const pct = plan.storageBytes ? Math.min(100, (user.storage_bytes / plan.storageBytes) * 100) : 0;
  const fresh = c.req.query("token");
  return page(c, {
    title: "Settings",
    page: "settings",
    noindex: true,
    body: html`<div class="narrow">
      <h1>Settings</h1>
      <section class="panel">
        <h2>Plan and storage</h2>
        <p><b>${plan.label}</b>${plan.storageBytes ? html` · ${humanBytes(user.storage_bytes)} of ${humanBytes(plan.storageBytes)} used` : html` · ${humanBytes(user.storage_bytes)} used, no limit`}</p>
        ${plan.storageBytes ? html`<div class="meter"><span style="width:${pct.toFixed(1)}%"></span></div>` : ""}
        ${plan.keepFullRenders ? html`<p class="muted">Full-quality renders are kept for your ${plan.keepFullRenders} newest versions per project (starred versions always). Older ones keep their 540p preview and source.</p>` : ""}
        ${plan.id === "free" ? html`<a class="btn sm" href="/pricing">See Pro</a>` : ""}
      </section>
      <section class="panel">
        <h2>CLI and agent tokens</h2>
        <p class="muted">The easy way is <code>retake login</code>. For CI or sandboxed agents, create a token and set <code>RETAKES_TOKEN</code>.</p>
        ${fresh ? html`<div class="notice">Copy this now; it won't be shown again.${codeBlock(fresh)}</div>` : ""}
        <form class="inline" method="post" action="/settings/tokens"><input name="label" placeholder="label, e.g. github-actions" maxlength="80"><button class="btn sm">Create token</button></form>
        <ul class="list">${tokens.results.map(
          (t) => html`<li><span><b>${t.label ?? "token"}</b> <span class="muted">created ${ago(t.created_at)}${t.last_used_at ? `, used ${ago(t.last_used_at)}` : ", never used"}</span></span>
            <form method="post" action="/settings/tokens/${t.id}/revoke"><button class="btn ghost sm danger">Revoke</button></form></li>`,
        )}</ul>
      </section>
      <section class="panel"><form method="post" action="/logout"><button class="btn ghost sm">Log out</button></form></section>
      <section class="panel danger-panel">
        <h2>Delete account</h2>
        <p class="muted">Deletes your account, every project and version, your comments and your CLI tokens. Forks other people made of your public projects keep working. This can't be undone.</p>
        <form class="inline" method="post" action="/settings/delete" data-confirm="Delete your account and everything in it? This can't be undone.">
          <input name="confirm" required autocomplete="off" placeholder="type ${user.handle} to confirm" aria-label="Type your handle to confirm">
          <button class="btn sm danger">Delete my account</button>
        </form>
      </section>
    </div>`,
  });
});

pages.post("/settings/delete", async (c) => {
  const user = requireUser(c);
  const form = await c.req.formData();
  if (String(form.get("confirm") ?? "").trim().toLowerCase() !== user.handle.toLowerCase()) throw new HttpError(400, "Type your handle exactly to delete your account.");
  await destroySession(c);
  await deleteAccount(c.env, user.id);
  return c.redirect("/");
});

pages.post("/settings/tokens", async (c) => {
  const user = requireUser(c);
  const form = await c.req.formData();
  const token = await createToken(c.env, user.id, String(form.get("label") || "token").slice(0, 80));
  // Shown once; the URL isn't stored or logged by us beyond this redirect.
  c.header("cache-control", "no-store");
  return c.redirect(`/settings?token=${encodeURIComponent(token)}`);
});

pages.post("/settings/tokens/:id/revoke", async (c) => {
  const user = requireUser(c);
  await c.env.DB.prepare("DELETE FROM tokens WHERE id = ? AND user_id = ?").bind(c.req.param("id"), user.id).run();
  return c.redirect("/settings");
});

// ── Profiles and projects ────────────────────────────────────────────────────
pages.get("/:handle", async (c) => {
  const handle = c.req.param("handle");
  if (RESERVED.has(handle.toLowerCase())) throw notFound();
  const owner = await c.env.DB.prepare("SELECT id, handle, name, avatar_url, created_at FROM users WHERE handle = ?")
    .bind(handle)
    .first<{ id: string; handle: string; name: string | null; avatar_url: string | null; created_at: number }>();
  if (!owner) throw notFound("No such person.");
  const me = c.get("user");
  const mine = me?.id === owner.id;
  const list = await gallery(c, `p.owner_id = ?${mine ? "" : " AND p.visibility = 'public'"}`, [owner.id], 60);
  const nPrivate = mine ? list.filter((p) => p.visibility === "private").length : 0;
  const origin = new URL(c.req.url).origin;
  return page(c, {
    title: `@${owner.handle}`,
    canonicalPath: `/${owner.handle}`,
    description: `Videos by @${owner.handle} on Retakes, with every version and the prompt behind it.`,
    noindex: !list.some((x) => x.visibility === "public"),
    body: html`<div class="profile">${avatar(owner.handle, owner.avatar_url, 64)}<div><h1>${owner.name ?? owner.handle}</h1><p class="muted">@${owner.handle} · joined ${ago(owner.created_at)}</p></div></div>
      ${mine && nPrivate ? html`<p class="muted own-note">${icon("lock", 13)} Projects with a lock are private: only you can see them.</p>` : ""}
      ${grid(
        list,
        mine
          ? html`<div class="empty-start"><h3>No videos yet</h3><p class="muted">Copy the prompt, paste it into your agent, and tell it what to make. New projects are private.</p>${copyPromptButton(origin, "Retakes")}</div>`
          : "No public projects yet.",
        mine,
      )}`,
  });
});

async function loadProject(c: Context<AppEnv>) {
  return readable(await projectByHandle(c.env, c.req.param("handle")!, c.req.param("slug")!), c.get("user"));
}

async function sourceOf(c: Context<AppEnv>, p: ProjectRow) {
  if (!p.forked_from_version_id) return null;
  return c.env.DB.prepare(
    `SELECT u.handle, sp.slug, sp.title, v.number, sp.visibility FROM versions v JOIN projects sp ON sp.id = v.project_id JOIN users u ON u.id = sp.owner_id WHERE v.id = ?`,
  )
    .bind(p.forked_from_version_id)
    .first<{ handle: string; slug: string; title: string; number: number; visibility: string }>();
}

function mediaUrls(v: VersionRow) {
  return {
    best: v.render_hash || v.preview_hash ? `/media/${v.id}/best` : null,
    preview: v.preview_hash ? `/media/${v.id}/preview` : null,
    poster: v.poster_hash ? `/media/${v.id}/poster` : null,
  };
}

// Link previews for a version: its poster as the image and its render as an inline video.
function versionMeta(p: ProjectRow, v: VersionRow, latest: number | null) {
  const m = mediaUrls(v);
  const isPublic = p.visibility === "public";
  const about = v.message ? `v${v.number}: ${v.message}` : `Version ${v.number}`;
  return {
    noindex: !isPublic,
    canonicalPath: `/${p.handle}/${p.slug}${v.number === latest ? "" : `/v/${v.number}`}`,
    description: `${about}. ${p.description ?? `A video by @${p.handle}`}, versioned with Retakes: every render, its source and the prompt behind it.`,
    ogType: m.best && isPublic ? "video.other" : "website",
    image: isPublic && m.poster ? m.poster : undefined,
    video: isPublic && m.best ? { url: m.best, width: v.width, height: v.height } : undefined,
  };
}

const fmtDate = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });

async function versionPage(c: Context<AppEnv>, p: ProjectRow, versions: VersionRow[], v: VersionRow | null) {
  const user = c.get("user");
  const base = `/${p.handle}/${p.slug}`;
  const owner = canWrite(p, user);
  const src = await sourceOf(c, p);
  const remixes = await c.env.DB.prepare(
    `${GALLERY_SQL} WHERE p.visibility = 'public' AND p.forked_from_version_id IN (SELECT id FROM versions WHERE project_id = ?) ORDER BY p.updated_at DESC LIMIT 12`,
  )
    .bind(p.id)
    .all<ProjectRow>();
  const openCounts = await c.env.DB.prepare("SELECT version_id, COUNT(*) AS n FROM comments WHERE project_id = ? AND status = 'open' GROUP BY version_id")
    .bind(p.id)
    .all<{ version_id: string; n: number }>();
  const openBy = Object.fromEntries(openCounts.results.map((r) => [r.version_id, r.n]));
  const origin = new URL(c.req.url).origin;
  const remoteFlagStr = remoteFlag(origin);
  const latest = versions[0]?.number ?? null;
  const crumbs = [{ label: `@${p.handle}`, href: `/${p.handle}` }, { label: p.slug, href: base }];
  const ownerRow = await c.env.DB.prepare("SELECT name, avatar_url FROM users WHERE id = ?").bind(p.owner_id).first<{ name: string | null; avatar_url: string | null }>();

  const visForm = owner
    ? p.visibility === "private"
      ? html`<form method="post" action="${base}/visibility" data-confirm="Make this project public? Anyone with the link can watch it, and it shows up in Explore where people can fork and remix it."><input type="hidden" name="visibility" value="public"><button class="btn sm">${icon("globe", 14)} Make public</button></form>`
      : html`<form method="post" action="${base}/visibility"><input type="hidden" name="visibility" value="private"><button class="btn ghost sm">${icon("lock", 14)} Make private</button></form>`
    : "";

  const side = html`<aside class="pside">
    <div class="pcard">
      <h1 class="ptitle">${p.title}</h1>
      <a class="powner" href="/${p.handle}">${avatar(p.handle, ownerRow?.avatar_url ?? null, 22)}<span>${ownerRow?.name ?? p.handle}</span><span class="muted">@${p.handle}</span></a>
      <div class="pchips">${visibilityChip(p.visibility)}<span class="chip">${engineLabel(p.engine)}</span></div>
      ${p.description ? html`<p class="pdesc">${p.description}</p>` : ""}
      ${src ? html`<p class="pfrom">${icon("fork", 13)} ${p.fork_kind === "remix" ? "Remixed from" : "Forked from"} ${src.visibility === "public" ? html`<a href="/${src.handle}/${src.slug}/v/${src.number}">@${src.handle}/${src.slug} v${src.number}</a>` : "a private project"}</p>` : ""}
      <div class="pstats"><span><b>${p.version_count}</b> version${p.version_count === 1 ? "" : "s"}</span><span><b>${p.fork_count}</b> fork${p.fork_count === 1 ? "" : "s"}</span><span><b>${p.remix_count}</b> remix${p.remix_count === 1 ? "" : "es"}</span></div>
      ${owner ? html`<div class="pvis">${visForm}<p class="muted">${p.visibility === "private" ? "Only you can see this project." : "Anyone with the link can watch, fork and remix it."}</p></div>` : ""}
      ${owner
        ? html`<details class="danger-zone"><summary>Delete project</summary>
            <form method="post" action="${base}/delete" data-confirm="Delete ${p.slug} and all its versions, files and comments? This can't be undone.">
              <p class="muted">Deletes every version, file and comment. Forks other people made keep working. This can't be undone.</p>
              <label><span>Type <b>${p.slug}</b> to confirm</span><input name="confirm" required autocomplete="off"></label>
              <button class="btn sm danger">Delete forever</button>
            </form></details>`
        : ""}
    </div>
    ${v ? html`<button class="srow" type="button" data-tab="t-files">${icon("file", 15)} Files <span class="grow"></span><small>${v.file_count}</small></button>` : ""}
    <div class="sh">Versions</div>
    <div class="vlist">${versions.map((x) => versionItem(base, x, v?.number ?? null, openBy[x.id] ?? 0, x.number === latest))}</div>
    ${remixes.results.length ? html`<div class="sh">Forks and remixes</div><div class="mini">${remixes.results.map((x) => html`<a href="/${x.handle}/${x.slug}">${icon("fork", 13)} @${x.handle}/${x.slug}</a>`)}</div>` : ""}
  </aside>`;

  if (!v)
    return page(c, {
      title: p.title,
      page: "version",
      wide: true,
      crumbs,
      noindex: true,
      body: html`<div class="proj">${side}<div class="pmain"><div class="stage empty"><div><p>No versions pushed yet.</p>${codeBlock('retake save -m "first cut" && retake push')}</div></div></div></div>`,
    });

  const files = await readManifest(c.env, v);
  const parent = v.parent_number != null ? versions.find((x) => x.number === v.parent_number) : versions.find((x) => x.number < v.number);
  const changes = parent ? diffManifests(await readManifest(c.env, parent), files) : null;
  const comments = await commentsFor(c.env, v.id);
  const target = `${p.handle}/${p.slug}@${v.number}`;
  const agentPrompt = `Remix ${origin}${base}/v/${v.number} for my product: run \`retake remix ${target} my-video${remoteFlagStr}\`, read REMIX.md, then build it in that style and save each render with retake.`;

  const data = {
    project: { id: p.id, handle: p.handle, slug: p.slug },
    version: { ...versionJson(v), urls: mediaUrls(v) },
    parent: parent ? { id: parent.id, number: parent.number } : null,
    changes,
    files: Object.entries(files).map(([path, f]) => ({ path, size: f.s })),
    comments,
    me: user ? { handle: user.handle } : null,
    isOwner: owner,
  };

  const r = v.render_hash
    ? `${v.width ?? "?"}×${v.height ?? "?"} · ${v.duration ? v.duration.toFixed(2) + "s" : "?"}${v.fps ? ` · ${v.fps} fps` : ""} · ${humanBytes(v.render_bytes)}`
    : "no render";
  const nChanges = changes ? changes.added.length + changes.removed.length + changes.changed.length : 0;
  const prevNum = v.parent_number ?? versions.find((x) => x.number < v.number)?.number ?? null;

  return page(c, {
    title: `${p.title} v${v.number}`,
    page: "version",
    wide: true,
    crumbs,
    ...versionMeta(p, v, latest),
    body: html`<div class="proj">
${side}
<div class="pmain">
  <div class="vhead">
    <b>Version ${v.number}</b>${v.number === latest ? html`<span class="latest">Latest</span>` : ""}
    <span class="muted">${fmtDate(v.created_at)}</span>
    ${agentChip(v.agent)}
    ${v.render_pruned ? html`<span class="chip warn" title="The free plan keeps full renders for the newest versions. The source is all here, so it can be re-rendered.">preview only</span>` : ""}
    <span class="grow"></span>
    ${owner ? html`<form method="post" action="${base}/v/${v.number}/star"><button class="ib star${v.starred ? " on" : ""}" title="Star: always keep the full render">★</button></form>` : ""}
  </div>
  <div class="player" id="player">
    ${data.version.urls.best
      ? html`<div class="stage"><video id="video" src="${data.version.urls.best}" ${data.version.urls.poster ? html`poster="${data.version.urls.poster}"` : ""} preload="metadata" playsinline></video><div class="pins" id="pins"></div><div class="mark-hint" id="markHint">Click the spot in the frame</div></div>
        <div class="scrub" id="scrub"><div class="scenes" id="scenes"></div><div class="track"><div class="fill" id="fill"></div><div class="marks" id="marks"></div></div></div>
        <div class="pbar">
          <button class="ib play" id="play" type="button" aria-label="Play">▶</button>
          <button class="ib" id="back" type="button" title="Back one frame (,)">‹</button>
          <button class="ib" id="fwd" type="button" title="Forward one frame (.)">›</button>
          <span class="tc" id="tc">0:00.00</span>
          <span class="scene-now" id="sceneNow"></span>
          <span class="grow"></span>
          <span class="rinfo">${r}</span>
          ${user ? html`<button class="btn sm" id="addComment" type="button">${icon("pin", 14)} Comment</button>` : html`<a class="btn ghost sm" href="/login?next=${encodeURIComponent(`${base}/v/${v.number}`)}">Sign in to comment</a>`}
        </div>`
      : html`<div class="stage empty">${shader("silk", 2, "cover", 0.5)}<p>This version has no render. Its source is below.</p></div>`}
  </div>
  <div class="vbar">
    <h2>${v.message ?? "untitled"}</h2>
    <div class="vactions">
      <button class="btn ghost sm" type="button" data-copy="${origin}${base}/v/${v.number}" data-label="Copy link">${icon("link", 14)} Copy link</button>
      ${data.version.urls.best ? html`<a class="btn ghost sm" href="${data.version.urls.best}" download="${p.slug}-v${v.number}.mp4">${icon("download", 14)} Download</a>` : ""}
      ${versions.length > 1 && prevNum != null && prevNum !== v.number ? html`<a class="btn ghost sm" href="${base}/compare?a=${prevNum}&b=${v.number}">${icon("compare", 14)} Compare</a>` : ""}
      <button class="btn ghost sm" type="button" data-open="remix-modal">${icon("sparkle", 14)} Use this style</button>
      ${user && !owner ? html`<form method="post" action="${base}/fork"><input type="hidden" name="n" value="${v.number}"><button class="btn ghost sm">${icon("fork", 14)} Fork</button></form>` : ""}
      ${!user ? html`<a class="btn ghost sm" href="/login?next=${encodeURIComponent(base)}">${icon("fork", 14)} Fork</a>` : ""}
    </div>
  </div>
  <div class="changed">
    <div class="lbl">What was asked for in version ${v.number}</div>
    ${v.prompt ? html`<p>${v.prompt}</p>` : html`<p class="muted">No prompt recorded. Agents pass <code>--prompt</code> to <code>retake save</code>.</p>`}
  </div>
  <div class="tabs" role="tablist">
    <button class="tab on" data-tab="t-comments" type="button">${icon("message", 14)} Comments <span class="count" id="ccount">${comments.length}</span></button>
    <button class="tab" data-tab="t-changes" type="button">${icon("history", 14)} Changes${changes ? html` <span class="count">${nChanges}</span>` : ""}</button>
    <button class="tab" data-tab="t-files" type="button">${icon("file", 14)} Files <span class="count">${v.file_count}</span></button>
  </div>
  <div class="tabp on" id="t-comments"><ul class="comments" id="comments"></ul><p class="muted empty-note" id="noComments">No comments on this version yet. Press <b>Comment</b>, click the spot in the frame, and say what should change.</p></div>
  <div class="tabp" id="t-changes">${changes ? html`<p class="muted">Compared with version ${parent!.number}.</p><ul class="changes" id="changes"></ul><div class="diff" id="diff"></div>` : html`<p class="muted">First version.</p>`}</div>
  <div class="tabp" id="t-files"><ul class="files" id="files"></ul><div class="viewer" id="viewer"></div></div>
  <div class="cli-hint"><span class="muted">${icon("terminal", 14)} From your terminal</span>${codeBlock(`retake fork ${target}${remoteFlagStr}`)}</div>
</div>
</div>
<div class="modal" id="remix-modal" hidden>
  <div class="modal-box">
    <button class="ib close" type="button" data-close aria-label="Close">✕</button>
    <h2>${icon("sparkle", 18)} Use this style</h2>
    <p>Starts a new private project of your own with this video as the reference: the render, its full source, a watch pack and a brief with the scene map for your agent.</p>
    <p class="muted">Hand your agent this:</p>
    ${codeBlock(agentPrompt)}
    <p class="muted">Or run it yourself:</p>
    ${codeBlock(`retake remix ${target} my-video${remoteFlagStr}`)}
  </div>
</div>
${jsonScript("page-data", data)}`,
  });
}

pages.get("/:handle/:slug", async (c) => {
  const p = await loadProject(c);
  const versions = await versionsOf(c.env, p.id);
  // Land on the newest version you can watch; source-only versions are one click away.
  return versionPage(c, p, versions, versions.find((x) => x.render_hash || x.preview_hash) ?? versions[0] ?? null);
});

pages.get("/:handle/:slug/v/:n", async (c) => {
  const p = await loadProject(c);
  const versions = await versionsOf(c.env, p.id);
  const v = versions.find((x) => x.number === Number(c.req.param("n")));
  if (!v) throw notFound("No such version.");
  return versionPage(c, p, versions, v);
});

pages.get("/:handle/:slug/compare", async (c) => {
  const p = await loadProject(c);
  const versions = await versionsOf(c.env, p.id);
  if (versions.length < 1) throw notFound();
  const b = versions.find((x) => x.number === Number(c.req.query("b"))) ?? versions[0];
  const a = versions.find((x) => x.number === Number(c.req.query("a"))) ?? versions.find((x) => x.number < b.number) ?? b;
  const [ma, mb] = await Promise.all([readManifest(c.env, a), readManifest(c.env, b)]);
  const base = `/${p.handle}/${p.slug}`;
  const pick = (name: string, cur: number) =>
    html`<select name="${name}" onchange="this.form.submit()">${versions.map((x) => html`<option value="${x.number}" ${x.number === cur ? raw("selected") : ""}>v${x.number} · ${x.message ?? ""}</option>`)}</select>`;
  const side = (v: VersionRow, id: string) => html`<div class="cside">
      <div class="clabel"><b>v${v.number}</b><span class="msg" title="${v.message ?? ""}">${v.message ?? ""}</span>${agentChip(v.agent)}</div>
      ${v.render_hash || v.preview_hash ? html`<video id="${id}" src="/media/${v.id}/best" preload="auto" playsinline muted></video>` : html`<div class="stage empty"><p>No render</p></div>`}
      <div class="cprompt">${v.prompt ? v.prompt : html`<span class="muted">No prompt recorded.</span>`}</div>
    </div>`;
  const data = {
    a: { ...versionJson(a), urls: mediaUrls(a) },
    b: { ...versionJson(b), urls: mediaUrls(b) },
    changes: diffManifests(ma, mb),
    scenes: timelineOf(b),
  };
  return page(c, {
    title: `${p.title}: v${a.number} vs v${b.number}`,
    page: "compare",
    noindex: true,
    wide: true,
    crumbs: [{ label: `@${p.handle}`, href: `/${p.handle}` }, { label: p.slug, href: base }, { label: "compare" }],
    body: html`<div class="page-h"><h1>${p.title}</h1></div>
<form class="cpick" method="get">${pick("a", a.number)}<span class="muted">vs</span>${pick("b", b.number)}
  <div class="seg" role="group"><button type="button" class="on" data-mode="side">Side by side</button><button type="button" data-mode="wipe">Wipe</button></div>
  <label class="audio-pick">Sound from <select id="audioFrom"><option value="b">v${b.number}</option><option value="a">v${a.number}</option><option value="none">none</option></select></label>
</form>
<div class="compare side" id="compare">${side(a, "va")}${side(b, "vb")}<input type="range" class="wipe" id="wipe" min="0" max="100" value="50" aria-label="Wipe position"></div>
<div class="scrub" id="scrub"><div class="scenes" id="scenes"></div><div class="track"><div class="fill" id="fill"></div></div></div>
<div class="pbar"><button class="ib" id="play" type="button">▶</button><button class="ib" id="back" type="button">‹</button><button class="ib" id="fwd" type="button">›</button><span class="tc" id="tc">0:00.00</span>
  <span class="muted dur-note">${a.duration && b.duration ? `v${a.number} ${fmtTime(a.duration)} · v${b.number} ${fmtTime(b.duration)}` : ""}</span></div>
<h3>Source changes</h3><ul class="changes" id="changes"></ul><div class="diff" id="diff"></div>
${jsonScript("page-data", data)}`,
  });
});

pages.post("/:handle/:slug/fork", async (c) => {
  const user = requireUser(c);
  const src = await loadProject(c);
  const form = await c.req.formData();
  const n = Number(form.get("n"));
  const v = (n ? await versionByNumber(c.env, src.id, n) : null) ?? (await versionsOf(c.env, src.id))[0];
  if (!v) throw notFound();
  const p = await forkProject(c.env, user, src, v);
  return c.redirect(`/${p.handle}/${p.slug}`);
});

pages.post("/:handle/:slug/delete", async (c) => {
  const user = requireUser(c);
  const p = await loadProject(c);
  if (!canWrite(p, user)) throw new HttpError(403, "Not your project.");
  const form = await c.req.formData();
  if (String(form.get("confirm") ?? "").trim().toLowerCase() !== p.slug.toLowerCase()) throw new HttpError(400, "Type the project name exactly to delete it.");
  await deleteProject(c.env, p);
  return c.redirect(`/${p.handle}`);
});

pages.post("/:handle/:slug/visibility", async (c) => {
  const user = requireUser(c);
  const p = await loadProject(c);
  if (!canWrite(p, user)) throw new HttpError(403, "Not your project.");
  const form = await c.req.formData();
  const vis = form.get("visibility") === "public" ? "public" : "private";
  await c.env.DB.prepare("UPDATE projects SET visibility = ?, updated_at = ? WHERE id = ?").bind(vis, now(), p.id).run();
  return c.redirect(`/${p.handle}/${p.slug}`);
});

pages.post("/:handle/:slug/v/:n/star", async (c) => {
  const user = requireUser(c);
  const p = await loadProject(c);
  if (!canWrite(p, user)) throw new HttpError(403, "Not your project.");
  await c.env.DB.prepare("UPDATE versions SET starred = 1 - starred WHERE project_id = ? AND number = ?").bind(p.id, Number(c.req.param("n"))).run();
  return c.redirect(`/${p.handle}/${p.slug}/v/${c.req.param("n")}`);
});
