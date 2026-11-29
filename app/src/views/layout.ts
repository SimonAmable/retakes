import type { Bindings, ProjectRow, User, VersionRow } from "../types";
import { html, raw, type Raw } from "../lib/html";
import { isSelfHosted } from "../lib/plans";
import { ago, DEFAULT_REMOTE, remoteFlag } from "../lib/util";
import { agentRow, agentStack } from "./agents";

// A live shader canvas (see public/static/shaders.js). The CSS background is the no-WebGL fallback.
export function shader(name: string, seed = 1, cls = "", dim = 1) {
  return html`<canvas class="shader ${cls}" data-shader="${name}" data-seed="${String(seed)}" data-dim="${String(dim)}" aria-hidden="true"></canvas>`;
}

export type Crumb = { label: string; href?: string };
export type PageOpts = {
  title?: string;
  user: User | null;
  env: Bindings;
  page?: string;
  body: Raw;
  description?: string;
  wide?: boolean;
  crumbs?: Crumb[];
  origin?: string;
  // Link previews and indexing.
  image?: string; // absolute or root-relative; defaults to the site card
  video?: { url: string; width?: number | null; height?: number | null };
  ogType?: string;
  noindex?: boolean;
  jsonLd?: object;
  markdown?: string; // a Markdown version of this page, for agents
  canonicalPath?: string;
};

export const REPO_URL = "https://github.com/SimonAmable/retakes";
export const SITE_DESCRIPTION =
  "Version control for AI-made video. Every render your agent makes is saved with its source and prompt. Compare cuts, pin notes to frames, and your agent pulls the fix list.";

const GITHUB = raw(`<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>`);

const abs = (origin: string, u: string) => (u.startsWith("http") ? u : origin + u);

const LOGO = raw(`<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="1.5" y="3.5" width="21" height="17" rx="4.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10 8.6v6.8l5.6-3.4z" fill="currentColor"/><path d="M5 3.5v17M19 3.5v17" stroke="currentColor" stroke-width="1.2" stroke-dasharray="1.6 2.2" opacity=".55"/></svg>`);

// Small stroke icons (24 grid). Drawn for this app; keep them simple.
const ICONS: Record<string, string> = {
  copy: `<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>`,
  lock: `<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>`,
  globe: `<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9M12 3c-2.6 2.6-3.8 5.6-3.8 9s1.2 6.4 3.8 9"/>`,
  link: `<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>`,
  download: `<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>`,
  fork: `<circle cx="6" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="12" cy="19" r="2"/><path d="M6 7v1a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V7M12 11v6"/>`,
  sparkle: `<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z"/>`,
  compare: `<rect x="3" y="5" width="8" height="14" rx="1.5"/><rect x="13" y="5" width="8" height="14" rx="1.5"/>`,
  history: `<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3 4v4.5h4.5M12 8v4l3 2"/>`,
  message: `<path d="M20.5 11.5a8 8 0 0 1-11.7 7.1L4 20l1.3-4.4A8 8 0 1 1 20.5 11.5z"/>`,
  file: `<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>`,
  info: `<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>`,
  layers: `<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>`,
  eye: `<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>`,
  terminal: `<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7 9l3 3-3 3M13 15h4"/>`,
  check: `<path d="M5 12.5l4.5 4.5L19 7.5"/>`,
  pin: `<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>`,
  wave: `<path d="M3 12h2l2-5 3 10 3-14 3 12 2-6 1 3h2"/>`,
  arrow: `<path d="M5 12h14M13 6l6 6-6 6"/>`,
  server: `<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>`,
};

export function icon(name: string, size = 16) {
  return raw(
    `<svg class="i" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? ""}</svg>`,
  );
}

// The prompt a person pastes into their agent to get started. Kept in one place so the
// home page, the modal and the docs all say the same thing.
export function installPrompt(origin: string, brand = "Retakes") {
  const remote = remoteFlag(origin);
  return `Install the ${brand} CLI with \`npm i -g retakes-cli\` (it needs Node 20+ and ffmpeg; if either is missing, tell me the one command to install it). Then run \`retake skill install\` so you know how to use it, and \`retake login${remote}\`: I'll approve the code in my browser. After that, ask me what video to make. Save every render with \`retake save\`, push it with \`retake push\` (projects stay private until I ask to share them), and give me the link.`;
}

export function layout(o: PageOpts) {
  const brand = "Retakes";
  const title = o.title ? `${o.title} · ${brand}` : `${brand}: version control for agent-made video`;
  const origin = o.origin ?? DEFAULT_REMOTE;
  const prompt = installPrompt(origin, brand);
  const desc = o.description ?? SITE_DESCRIPTION;
  const image = abs(origin, o.image ?? "/static/og.jpg");
  const url = o.canonicalPath ? origin + o.canonicalPath : null;
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
${o.noindex ? html`<meta name="robots" content="noindex">` : ""}
${url ? html`<link rel="canonical" href="${url}">` : ""}
<meta property="og:site_name" content="${brand}">
<meta property="og:type" content="${o.ogType ?? "website"}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
${url ? html`<meta property="og:url" content="${url}">` : ""}
<meta property="og:image" content="${image}">
${o.video
  ? html`<meta property="og:video" content="${abs(origin, o.video.url)}"><meta property="og:video:type" content="video/mp4">${o.video.width ? html`<meta property="og:video:width" content="${String(o.video.width)}"><meta property="og:video:height" content="${String(o.video.height ?? "")}">` : ""}`
  : ""}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${desc}">
<meta name="twitter:image" content="${image}">
${o.markdown ? html`<link rel="alternate" type="text/markdown" href="${o.markdown}">` : ""}
<link rel="alternate" type="text/plain" title="llms.txt" href="/llms.txt">
${o.jsonLd ? raw(`<script type="application/ld+json">${JSON.stringify(o.jsonLd).replace(/</g, "\\u003c")}</script>`) : ""}
<link rel="icon" href="/static/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/static/app.css">
</head>
<body data-page="${o.page ?? ""}">
<header class="top">
  <div class="top-in">
    <a class="logo" href="/">${LOGO}<span>${brand}</span></a>
    ${o.crumbs?.length
      ? html`<nav class="tcrumbs" aria-label="Breadcrumb">${o.crumbs.map((c) => html`<span class="sep">/</span>${c.href ? html`<a href="${c.href}">${c.label}</a>` : html`<span>${c.label}</span>`}`)}</nav>`
      : html`<nav class="nav"><a href="/explore">Explore</a>${isSelfHosted(o.env) ? "" : html`<a href="/pricing">Pricing</a>`}<a href="/docs">Docs</a></nav>`}
    <span class="grow"></span>
    <a class="gh" href="${REPO_URL}" title="Source on GitHub" aria-label="Source on GitHub">${GITHUB}</a>
    <div class="me">
      ${o.user
        ? html`<a class="me-link" href="/${o.user.handle}" title="Your projects">${avatar(o.user.handle, o.user.avatar_url, 26)}<span>@${o.user.handle}</span></a>
            <a class="btn ghost sm hide-sm" href="/settings">Settings</a>`
        : html`<a class="btn ghost sm" href="/login">Sign in</a>`}
    </div>
  </div>
</header>
<main class="${o.wide ? "wrap wide" : "wrap"}">${o.body}</main>
<footer class="foot"><div class="wrap foot-in">
  <span class="foot-brand">${LOGO} ${brand} is source available, free for personal use.</span>
  <span class="grow"></span>
  <a href="/explore">Explore</a><a href="/docs">Docs</a>${isSelfHosted(o.env) ? "" : html`<a href="/pricing">Pricing</a>`}<a href="/docs#self-host">Self-host</a><a href="${REPO_URL}">GitHub</a>${isSelfHosted(o.env) && !o.env.OPERATOR_NAME ? "" : html`<a href="/privacy">Privacy</a><a href="/terms">Terms</a>`}
</div></footer>
${startModal(prompt)}
<script type="module" src="/static/app.js"></script>
</body>
</html>`;
}

// "Copied. Here's what to do next." Opened by any [data-copy][data-then="start-modal"] button.
function startModal(prompt: string) {
  return html`<div class="modal" id="start-modal" hidden role="dialog" aria-modal="true" aria-labelledby="start-title">
  <div class="modal-box wide">
    <button class="ib close" type="button" data-close aria-label="Close">✕</button>
    <h2 id="start-title"><span class="ok-dot">${icon("check", 14)}</span>Copied. Here's what to do next.</h2>
    <div class="howto">
      <figure class="how">
        <div class="how-art">
          ${agentRow(false)}
          <div class="fake-input"><p>${prompt}</p><div class="fi-row"><kbd class="mod">Ctrl</kbd><kbd>V</kbd><span class="grow"></span><span class="send">${icon("arrow", 14)}</span></div></div>
        </div>
        <figcaption><b><span class="n">1</span>Paste it into your agent</b><span>Claude Code, Codex or whichever one you use.</span></figcaption>
      </figure>
      <figure class="how">
        <div class="how-art chat">
          <p class="bub agent">What should the video be?</p>
          <p class="bub you">Make a 30-second launch ad from my landing page.</p>
        </div>
        <figcaption><b><span class="n">2</span>Tell it what to make</b><span>A first prompt can be this short.</span></figcaption>
      </figure>
      <figure class="how">
        <div class="how-art chat">
          <p class="bub agent">Here's version 1 of your video.</p>
          <div class="mini-player">${shader("lumen", 2, "cover")}<span class="mp-title">Ship the cut.</span><span class="mp-play">${raw(`<svg viewBox="0 0 24 24" width="14" height="14"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>`)}</span><span class="mp-lock">${icon("lock", 12)} private</span></div>
        </div>
        <figcaption><b><span class="n">3</span>Get your link</b><span>Approve the sign-in and your agent hands you a private link.</span></figcaption>
      </figure>
    </div>
    <details class="prompt-peek"><summary>See the prompt</summary>${codeBlock(prompt)}</details>
  </div>
</div>`;
}

export function avatar(handle: string, url: string | null, size = 32) {
  if (url) return html`<img class="av" src="${url}" width="${size}" height="${size}" alt="">`;
  const hue = [...handle].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
  return html`<span class="av av-txt" style="--s:${size}px;--h:${hue}">${handle.slice(0, 1).toUpperCase()}</span>`;
}

export const engineLabel = (e: string) => ({ hyperframes: "HyperFrames", remotion: "Remotion", generic: "Video" })[e] ?? e;

export function visibilityChip(v: string) {
  return v === "private" ? html`<span class="chip priv">${icon("lock", 12)} Private</span>` : html`<span class="chip pub">${icon("globe", 12)} Public</span>`;
}

export function projectCard(p: ProjectRow & { cover_id?: string | null; head_duration?: number | null; head_poster?: string | null }, showVisibility = false) {
  const href = `/${p.handle}/${p.slug}`;
  return html`<a class="card" href="${href}">
    <div class="thumb">${p.cover_id && p.head_poster
      ? html`<img loading="lazy" src="/media/${p.cover_id}/poster" alt="">`
      : html`${shader("mono", p.title.length % 7, "cover")}<div class="thumb-empty">no render yet</div>`}
      ${p.head_duration ? html`<span class="dur">${p.head_duration.toFixed(1)}s</span>` : ""}
      ${showVisibility && p.visibility === "private" ? html`<span class="tlock" title="Private">${icon("lock", 12)}</span>` : ""}
    </div>
    <div class="card-b">
      <div class="card-t">${p.title}</div>
      <div class="card-m">
        <span>@${p.handle}</span><span>${p.version_count} version${p.version_count === 1 ? "" : "s"}</span>
        ${p.fork_count ? html`<span>${p.fork_count} fork${p.fork_count === 1 ? "" : "s"}</span>` : ""}
        ${p.remix_count ? html`<span>${p.remix_count} remix${p.remix_count === 1 ? "" : "es"}</span>` : ""}
        <span class="grow"></span>
        <span class="chip">${engineLabel(p.engine)}</span>
      </div>
    </div>
  </a>`;
}

export function grid(projects: ProjectRow[], empty: string | Raw, showVisibility = false) {
  if (!projects.length) return html`<div class="empty">${empty}</div>`;
  return html`<div class="grid">${projects.map((p) => projectCard(p, showVisibility))}</div>`;
}

export function agentChip(agent: string | null) {
  const label = ({ "claude-code": "Claude Code", codex: "Codex", cursor: "Cursor", human: "by hand" } as Record<string, string>)[agent ?? ""] ?? agent ?? "unknown";
  return html`<span class="chip agent agent-${agent ?? "x"}">${label}</span>`;
}

export function versionItem(base: string, v: VersionRow, current: number | null, openCount = 0, latest = false) {
  const thumb = v.poster_hash ? html`<img loading="lazy" src="/media/${v.id}/poster" alt="">` : html`<span class="vt-empty">${icon("file", 14)}</span>`;
  return html`<a class="vitem${v.number === current ? " on" : ""}" href="${base}/v/${v.number}">
    <span class="vthumb">${thumb}</span>
    <span class="vbody">
      <span class="vtop"><b>Version ${v.number}</b>${latest ? html`<span class="latest">Latest</span>` : ""}${openCount ? html`<span class="open" title="Open comments">${openCount}</span>` : ""}</span>
      <span class="vmsg">${v.message ?? "untitled"}</span>
      <span class="vmeta">${agentChip(v.agent)} ${ago(v.created_at)}${v.render_hash ? (v.render_pruned ? " · preview" : "") : " · source only"}${v.starred ? " · ★" : ""}</span>
    </span>
  </a>`;
}

export function codeBlock(cmd: string) {
  return html`<div class="code"><code>${cmd}</code><button class="copy" data-copy="${cmd}" type="button" aria-label="Copy">${icon("copy", 14)}</button></div>`;
}

export function copyPromptButton(origin: string, brand: string, label = "Copy prompt", cls = "btn lg") {
  return html`<button class="${cls}" type="button" data-copy="${installPrompt(origin, brand)}" data-then="start-modal">${icon("copy", 16)} ${label}</button>`;
}

// The pill form: agent marks on the left, the copy action on the right.
export function copyPromptPill(origin: string, brand: string) {
  return html`<button class="cta-pill" type="button" data-copy="${installPrompt(origin, brand)}" data-then="start-modal">${agentStack()}<span class="cta-act">${icon("copy", 15)} Copy prompt</span></button>`;
}
