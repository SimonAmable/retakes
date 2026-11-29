// Files for search engines and AI agents: robots.txt, sitemap.xml and llms.txt.
import { Hono } from "hono";
import type { AppEnv } from "../types";
import { isSelfHosted } from "../lib/plans";
import { installPrompt, REPO_URL, SITE_DESCRIPTION } from "../views/layout";

export const agentFiles = new Hono<AppEnv>();

const text = (body: string, type = "text/plain") =>
  new Response(body, { headers: { "content-type": `${type}; charset=utf-8`, "cache-control": "public, max-age=3600" } });

agentFiles.get("/robots.txt", (c) => {
  const origin = new URL(c.req.url).origin;
  return text(`User-agent: *
Allow: /
Disallow: /settings
Disallow: /device
Disallow: /auth/
Disallow: /login

Sitemap: ${origin}/sitemap.xml
`);
});

agentFiles.get("/sitemap.xml", async (c) => {
  const origin = new URL(c.req.url).origin;
  const fixed = ["/", "/explore", "/docs", ...(isSelfHosted(c.env) ? [] : ["/pricing"]), "/privacy", "/terms"];
  const projects = await c.env.DB.prepare(
    `SELECT u.handle, p.slug, p.updated_at FROM projects p JOIN users u ON u.id = p.owner_id
     WHERE p.visibility = 'public' AND p.version_count > 0 ORDER BY p.updated_at DESC LIMIT 5000`,
  ).all<{ handle: string; slug: string; updated_at: number }>();
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const urls = [
    ...fixed.map((p) => `<url><loc>${origin}${p}</loc></url>`),
    ...projects.results.map(
      (p) => `<url><loc>${esc(`${origin}/${p.handle}/${p.slug}`)}</loc><lastmod>${new Date(p.updated_at).toISOString().slice(0, 10)}</lastmod></url>`,
    ),
  ];
  return text(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`, "application/xml");
});

// https://llmstxt.org: a short, Markdown map of the site for language models.
export function llmsTxt(origin: string) {
  return `# Retakes

> ${SITE_DESCRIPTION}

Retakes is two pieces: the \`retake\` CLI (npm package \`retakes-cli\`, Node 20+ and ffmpeg) that an AI coding agent runs inside a video project, and this web app, where each project's versions, renders, prompts and frame comments live. It works with any video engine; HyperFrames and Remotion projects also get scene-aware comments.

Projects are private until their owner makes them public. Public projects can be forked as-is or remixed.

## Get started

Paste this into Claude Code, Codex, Cursor or any coding agent:

\`\`\`
${installPrompt(origin)}
\`\`\`

## Docs

- [Full docs as Markdown](${origin}/docs.md): install, every CLI command, the review loop, watching and recreating video, engines, self-hosting
- [Docs (HTML)](${origin}/docs)

## Core commands

- \`retake init\`: start versioning the current folder
- \`retake save -m "what changed" --prompt "what I was asked"\`: record a version (source, render, prompt)
- \`retake push\`: upload new versions; prints the project link
- \`retake feedback\`: pull open frame comments as a fix list
- \`retake checkout <n>\`: put an earlier version's source back
- \`retake fork <handle>/<slug> <dir>\`: copy a public project to build on
- \`retake remix <handle>/<slug> <dir>\`: start a new project from a public one
- \`retake watch <video>\`: turn a video into images and notes an agent can read

## Links

- [Source code](${REPO_URL})
- [npm package](https://www.npmjs.com/package/retakes-cli)
- [Explore public videos](${origin}/explore)
- [Pricing](${origin}/pricing)
- [Privacy](${origin}/privacy) and [terms](${origin}/terms)
`;
}

agentFiles.get("/llms.txt", (c) => text(llmsTxt(new URL(c.req.url).origin)));
