// Two-column reading layout shared by the docs and the legal pages: a sticky contents list on
// the left (scroll-spy in app.js), a shader header and numbered sections on the right.
import { html } from "../lib/html";
import { icon, shader } from "./layout";

type Body = ReturnType<typeof html>;
export type DocSection = { id: string; title: string; icon?: string; body: Body };

export function docShell(o: {
  kicker: string;
  title: string;
  lede: Body | string;
  art?: string;
  seed?: number;
  updated?: string;
  sections: DocSection[];
  aside?: Body;
}) {
  return html`<div class="dshell">
  <aside class="dtoc" aria-label="On this page">
    <p class="dtoc-h">On this page</p>
    <nav>${o.sections.map((s) => html`<a href="#${s.id}" data-toc="${s.id}">${s.icon ? icon(s.icon, 14) : ""}<span>${s.title}</span></a>`)}</nav>
    ${o.aside ?? ""}
  </aside>
  <article class="dbody">
    <header class="dhead">${shader(o.art ?? "silk", o.seed ?? 2, "cover", 0.85)}
      <span class="dkick">${o.kicker}</span>
      <h1>${o.title}</h1>
      <p class="dlede">${o.lede}</p>
      ${o.updated ? html`<p class="dupd">Last updated ${o.updated}</p>` : ""}
    </header>
    ${o.sections.map((s) => html`<section class="dsec" id="${s.id}"><h2>${s.icon ? html`<span class="dsec-i">${icon(s.icon, 16)}</span>` : ""}${s.title}</h2>${s.body}</section>`)}
  </article>
</div>`;
}

// Numbered step cards: [title, body] pairs.
export function steps(items: [string, Body | string][]) {
  return html`<ol class="steps">${items.map(([t, b], i) => html`<li class="step"><span class="step-n">${i + 1}</span><div><b>${t}</b><div class="step-b">${b}</div></div></li>`)}</ol>`;
}
