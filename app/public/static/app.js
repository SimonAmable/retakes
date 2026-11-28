// Retakes web client: copy buttons, tabs, modals, the review player and compare view.
import { mountShaders } from "./shaders.js";
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") n.className = v;
    else if (k === "style") n.style.cssText = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) n.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return n;
};
const fmt = (t) => {
  if (t == null || !Number.isFinite(t)) return "0:00.00";
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(2).padStart(5, "0")}`;
};
const ago = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};
const bytes = (n) => {
  if (n == null) return "–";
  const u = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n < 10 && i ? n.toFixed(1) : Math.round(n)} ${u[i]}`;
};
function toast(msg) {
  const t = el("div", { class: "toast" }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}
async function api(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
const pageData = () => {
  const n = $("#page-data");
  return n ? JSON.parse(n.textContent) : null;
};

// ── everywhere ───────────────────────────────────────────────────────────────
document.addEventListener("click", async (e) => {
  const copy = e.target.closest("[data-copy]");
  if (copy) {
    const then = copy.dataset.then;
    let ok = true;
    try { await navigator.clipboard.writeText(copy.dataset.copy); }
    catch { ok = false; }
    if (then) {
      // The modal shows the prompt too, so a failed copy still leaves a way forward.
      const m = $(`#${then}`);
      m?.classList.toggle("copy-failed", !ok);
      const peek = m?.querySelector(".prompt-peek");
      if (peek && !ok) peek.open = true;
      openModal(m);
    } else if (ok) {
      const before = copy.innerHTML;
      copy.classList.add("done");
      if (copy.classList.contains("copy")) copy.textContent = "✓";
      else copy.textContent = "Copied";
      setTimeout(() => { copy.innerHTML = before; copy.classList.remove("done"); }, 1500);
    } else toast("Couldn't copy; select the text instead.");
  }
  const open = e.target.closest("[data-open]");
  if (open) openModal($(`#${open.dataset.open}`));
  if (e.target.closest("[data-close]") || e.target.classList.contains("modal")) closeModal(e.target.closest(".modal"));
  const tab = e.target.closest("[data-tab]");
  if (tab) {
    const id = tab.dataset.tab;
    $$(".tab[data-tab]").forEach((t) => t.classList.toggle("on", t.dataset.tab === id));
    $$(".tabp").forEach((p) => p.classList.toggle("on", p.id === id));
    if (!tab.classList.contains("tab")) $(".tabs")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
});
function openModal(m) {
  if (!m) return;
  m.removeAttribute("hidden");
  document.body.classList.add("modal-open");
  m.querySelector(".close")?.focus({ preventScroll: true });
}
function closeModal(m) {
  if (!m) return;
  m.setAttribute("hidden", "");
  if (!$(".modal:not([hidden])")) document.body.classList.remove("modal-open");
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") $$(".modal").forEach(closeModal);
});
// Forms that change who can see something ask first.
document.addEventListener("submit", (e) => {
  const msg = e.target.dataset?.confirm;
  if (msg && !confirm(msg)) e.preventDefault();
});
// Show the right shortcut key in the "paste it" illustration.
if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) $$("kbd.mod").forEach((k) => (k.textContent = "⌘"));

// ── line diff (same algorithm as the CLI) ────────────────────────────────────
function lineDiff(aText, bText) {
  const A = aText.split(/\r?\n/), B = bText.split(/\r?\n/);
  let s = 0;
  while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let ea = A.length, eb = B.length;
  while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) { ea--; eb--; }
  const a = A.slice(s, ea), b = B.slice(s, eb), n = a.length, m = b.length;
  if (n * m > 4e6) return null;
  const W = m + 1, L = new Uint32Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * W + j] = a[i] === b[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
  const ops = [];
  for (let k = 0; k < s; k++) ops.push([" ", A[k]]);
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push([" ", a[i++]]); j++; }
    else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) ops.push(["-", a[i++]]);
    else ops.push(["+", b[j++]]);
  }
  while (i < n) ops.push(["-", a[i++]]);
  while (j < m) ops.push(["+", b[j++]]);
  for (let k = ea; k < A.length; k++) ops.push([" ", A[k]]);
  return ops;
}
function renderDiff(ops, ctx = 3) {
  const pre = el("pre");
  const show = new Uint8Array(ops.length);
  ops.forEach(([t], i) => { if (t !== " ") for (let k = Math.max(0, i - ctx); k <= Math.min(ops.length - 1, i + ctx); k++) show[k] = 1; });
  let gap = false;
  ops.forEach(([t, line], i) => {
    if (!show[i]) { gap = true; return; }
    if (gap) { pre.append(el("span", { class: "dl h" }, "⋯")); gap = false; }
    pre.append(el("span", { class: `dl${t === "+" ? " a" : t === "-" ? " d" : ""}` }, `${t} ${line}`));
  });
  if (!ops.some(([t]) => t !== " ")) pre.append(el("span", { class: "dl h" }, "Only whitespace or line endings changed."));
  return pre;
}
const BINARY = /\.(png|jpe?g|webp|gif|avif|mp4|mov|webm|mkv|mp3|wav|m4a|ogg|aac|flac|woff2?|ttf|otf|zip|pdf|psd|blend|glb|gltf|bin)$/i;
const IMG = /\.(png|jpe?g|webp|gif|avif|svg)$/i;
const fileUrl = (vid, path) => `/api/v/${vid}/file?path=${encodeURIComponent(path)}`;

function changesList(listEl, diffEl, changes, aId, bId) {
  if (!listEl || !changes) return;
  const rows = [
    ...changes.changed.map((p) => ["mod", "~", p]),
    ...changes.added.map((p) => ["add", "+", p]),
    ...changes.removed.map((p) => ["del", "−", p]),
  ];
  if (!rows.length) { listEl.replaceWith(el("p", { class: "muted" }, "No source changes; only the render differs.")); return; }
  for (const [cls, sym, path] of rows) {
    const [sa, sb] = changes.sizes?.[path] ?? [];
    const li = el("li", {}, el("span", { class: `k ${cls}` }, sym), el("span", { class: "path" }, path), el("span", { class: "sz" }, cls === "mod" ? `${bytes(sa)} → ${bytes(sb)}` : bytes(sa ?? sb)));
    li.addEventListener("click", async () => {
      $$("li", listEl).forEach((x) => x.classList.toggle("on", x === li));
      diffEl.replaceChildren(el("p", { class: "muted" }, "Loading…"));
      try {
        if (IMG.test(path) || BINARY.test(path)) {
          const side = (vid, ok) => (ok ? (IMG.test(path) ? el("img", { src: fileUrl(vid, path), alt: "" }) : el("p", { class: "muted" }, `binary, ${bytes(ok)}`)) : el("p", { class: "muted" }, "not in this version"));
          diffEl.replaceChildren(el("div", { class: "pair" }, side(aId, cls !== "add" && (sa ?? 1)), side(bId, cls !== "del" && (sb ?? 1))));
          return;
        }
        const [ta, tb] = await Promise.all([
          cls === "add" ? "" : fetch(fileUrl(aId, path)).then((r) => r.text()),
          cls === "del" ? "" : fetch(fileUrl(bId, path)).then((r) => r.text()),
        ]);
        const ops = lineDiff(ta, tb);
        diffEl.replaceChildren(ops ? renderDiff(ops) : el("p", { class: "muted" }, "Too large to diff in the browser. Use `retake diff --patch`."));
      } catch (err) { diffEl.replaceChildren(el("p", { class: "muted" }, String(err.message || err))); }
    });
    listEl.append(li);
  }
}

// ── shared transport (play, frame step, scrubber, scenes) ────────────────────
function transport({ videos, master, fps, scenes, duration, onTime }) {
  const play = $("#play"), tc = $("#tc"), fill = $("#fill"), scrub = $("#scrub"), scenesEl = $("#scenes"), sceneNow = $("#sceneNow");
  const dur = () => master.duration || duration || 0;
  const step = 1 / (fps || 30);
  const seek = (t) => {
    t = Math.max(0, Math.min(dur(), t));
    for (const v of videos) if (v) v.currentTime = Math.min(t, (v.duration || t) - 0.001);
    paint();
  };
  const sceneEls = [];
  function drawScenes() {
    if (!scenesEl) return;
    scenesEl.replaceChildren();
    sceneEls.length = 0;
    const D = dur();
    if (!scenes?.length || !D) { scenesEl.style.display = "none"; return; }
    for (const s of scenes) {
      const n = el("div", { class: "scene", title: `${s.id}${s.file ? " · " + s.file : ""} · ${fmt(s.start)}`, style: `left:${(s.start / D) * 100}%;width:${(s.duration / D) * 100}%` }, s.id);
      scenesEl.append(n);
      sceneEls.push([s, n]);
    }
  }
  function paint() {
    const t = master.currentTime, D = dur();
    if (fill) fill.style.width = D ? `${(t / D) * 100}%` : "0";
    if (tc) tc.textContent = fmt(t);
    let cur = null;
    for (const [s, n] of sceneEls) {
      const on = t >= s.start && t < s.start + s.duration;
      n.classList.toggle("on", on);
      if (on) cur = s;
    }
    if (sceneNow) sceneNow.textContent = cur ? `${cur.file ?? cur.id} @ ${(t - cur.start).toFixed(2)}s` : "";
    onTime?.(t);
  }
  let raf = 0;
  const loop = () => {
    paint();
    for (const v of videos) if (v && v !== master && !master.paused && Math.abs(v.currentTime - master.currentTime) > 0.06 && master.currentTime < (v.duration || 0)) v.currentTime = master.currentTime;
    raf = requestAnimationFrame(loop);
  };
  const toggle = () => {
    if (master.paused) { for (const v of videos) v?.play().catch(() => {}); }
    else for (const v of videos) v?.pause();
  };
  master.addEventListener("play", () => { play.textContent = "❚❚"; cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); });
  master.addEventListener("pause", () => { play.textContent = "▶"; cancelAnimationFrame(raf); for (const v of videos) v?.pause(); paint(); });
  master.addEventListener("ended", () => { for (const v of videos) v?.pause(); });
  master.addEventListener("loadedmetadata", () => { drawScenes(); paint(); });
  master.addEventListener("seeked", paint);
  play?.addEventListener("click", toggle);
  $("#back")?.addEventListener("click", () => { for (const v of videos) v?.pause(); seek(master.currentTime - step); });
  $("#fwd")?.addEventListener("click", () => { for (const v of videos) v?.pause(); seek(master.currentTime + step); });
  let dragging = false;
  const at = (e) => {
    const track = $(".track", scrub).getBoundingClientRect();
    return ((e.clientX - track.left) / track.width) * dur();
  };
  scrub?.addEventListener("pointerdown", (e) => { if (e.target.closest(".mark")) return; dragging = true; scrub.setPointerCapture(e.pointerId); seek(at(e)); });
  scrub?.addEventListener("pointermove", (e) => dragging && seek(at(e)));
  scrub?.addEventListener("pointerup", () => (dragging = false));
  document.addEventListener("keydown", (e) => {
    if (e.target.closest("textarea, input, select")) return;
    if (e.key === " ") { e.preventDefault(); toggle(); }
    else if (e.key === "," || e.key === "ArrowLeft") { for (const v of videos) v?.pause(); seek(master.currentTime - (e.key === "," ? step : 1)); }
    else if (e.key === "." || e.key === "ArrowRight") { for (const v of videos) v?.pause(); seek(master.currentTime + (e.key === "." ? step : 1)); }
  });
  if (master.readyState >= 1) { drawScenes(); paint(); }
  return { seek, dur, paint, step };
}

// ── version page: player with frame comments ─────────────────────────────────
function versionPage() {
  const d = pageData();
  const video = $("#video");
  const v = d.version;
  changesList($("#changes"), $("#diff"), d.changes, d.parent?.id, v.id);
  filesTab(d);
  const commentsEl = $("#comments"), noComments = $("#noComments"), count = $("#ccount");
  let comments = d.comments;
  const sceneAt = (t) => v.timeline?.find((s) => t >= s.start && t < s.start + s.duration);

  if (!video) { renderComments(); return; }
  const stage = $(".stage"), pins = $("#pins"), marks = $("#marks");
  let draft = null;
  const tr = transport({ videos: [video], master: video, fps: v.render?.fps, scenes: v.timeline, duration: v.render?.duration, onTime: drawPins });

  // Where the picture actually sits inside the <video> box (letterboxing aside).
  function contentRect() {
    const r = video.getBoundingClientRect();
    const vw = video.videoWidth || 16, vh = video.videoHeight || 9;
    const scale = Math.min(r.width / vw, r.height / vh);
    const w = vw * scale, h = vh * scale;
    return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h, offX: (r.width - w) / 2, offY: (r.height - h) / 2 };
  }
  function pinEl(x, y, label, cls, onclick) {
    const cr = contentRect();
    const n = el("div", { class: `pin ${cls}`, style: `left:${cr.offX + x * cr.width}px;top:${cr.offY + y * cr.height}px` }, el("span", {}, label));
    if (onclick) n.addEventListener("click", onclick);
    return n;
  }
  function drawPins(t) {
    pins.replaceChildren();
    comments.forEach((cm, i) => {
      if (cm.x == null || Math.abs(cm.t - t) > 0.5) return;
      pins.append(pinEl(cm.x, cm.y, i + 1, cm.status === "resolved" ? "done" : "", () => focusComment(cm.id)));
    });
    if (draft?.x != null) pins.append(pinEl(draft.x, draft.y, "+", "draft"));
  }
  function drawMarks() {
    marks.replaceChildren();
    const D = tr.dur();
    if (!D) return;
    comments.forEach((cm) => {
      const m = el("div", { class: `mark${cm.status === "resolved" ? " done" : ""}`, style: `left:${(cm.t / D) * 100}%`, title: `${fmt(cm.t)} ${cm.body.slice(0, 60)}` });
      m.addEventListener("click", (e) => { e.stopPropagation(); video.pause(); tr.seek(cm.t); focusComment(cm.id); });
      marks.append(m);
    });
  }
  video.addEventListener("loadedmetadata", drawMarks);
  if (video.readyState >= 1) drawMarks();
  window.addEventListener("resize", () => drawPins(video.currentTime));

  function focusComment(id) {
    $$(".tab[data-tab]").forEach((t) => t.classList.toggle("on", t.dataset.tab === "t-comments"));
    $$(".tabp").forEach((p) => p.classList.toggle("on", p.id === "t-comments"));
    const n = document.getElementById(`cm-${id}`);
    n?.scrollIntoView({ behavior: "smooth", block: "center" });
    n?.animate([{ outline: "2px solid var(--pin)" }, { outline: "2px solid transparent" }], { duration: 1400 });
  }

  function renderComments() {
    commentsEl.replaceChildren();
    noComments.hidden = comments.length > 0;
    if (count) count.textContent = String(comments.length);
    comments.forEach((cm, i) => {
      const sc = sceneAt(cm.t);
      const canEdit = d.isOwner || d.me?.handle === cm.author.handle;
      const actions = canEdit
        ? el("div", { class: "cact" },
            el("button", { type: "button", onclick: () => setStatus(cm, cm.status === "resolved" ? "open" : "resolved") }, cm.status === "resolved" ? "Reopen" : "Resolve"),
            el("button", { type: "button", onclick: () => remove(cm) }, "Delete"))
        : null;
      commentsEl.append(
        el("li", { class: `cm${cm.status === "resolved" ? " done" : ""}`, id: `cm-${cm.id}` },
          el("span", { class: "num" }, i + 1),
          el("div", {},
            el("div", { class: "chead" },
              el("b", {}, `@${cm.author.handle}`),
              el("button", { class: "t", type: "button", onclick: () => { if (video) { video.pause(); tr?.seek(cm.t); } } }, fmt(cm.t)),
              sc ? el("span", { class: "where" }, `${sc.file ?? sc.id} @ ${(cm.t - sc.start).toFixed(2)}s`) : null,
              el("span", {}, ago(cm.createdAt)),
              cm.status === "resolved" ? el("span", { class: "chip" }, "resolved") : null,
              el("span", { class: "muted", title: "Comment id, for retake save --resolves" }, cm.id)),
            el("p", {}, cm.body),
            actions)));
    });
    if (video) { drawMarks(); drawPins(video.currentTime); }
  }
  async function setStatus(cm, status) {
    try { await api("PATCH", `/api/comments/${cm.id}`, { status }); cm.status = status; renderComments(); }
    catch (e) { toast(e.message); }
  }
  async function remove(cm) {
    if (!confirm("Delete this comment?")) return;
    try { await api("DELETE", `/api/comments/${cm.id}`); comments = comments.filter((x) => x !== cm); renderComments(); }
    catch (e) { toast(e.message); }
  }
  renderComments();

  // Composer: pause, optionally click the frame to mark a spot, write, post.
  const addBtn = $("#addComment");
  let composer = null;
  function openComposer() {
    if (composer) { composer.querySelector("textarea").focus(); return; }
    video.pause();
    draft = { t: video.currentTime, x: null, y: null };
    stage.classList.add("marking");
    const timeLbl = el("b", {}, fmt(draft.t));
    const ta = el("textarea", { placeholder: "What should change here?", maxlength: "4000" });
    const post = el("button", { class: "btn sm", type: "button" }, "Post");
    const cancel = el("button", { class: "btn ghost sm", type: "button" }, "Cancel");
    const region = el("span", {}, "Click the frame to mark a spot (optional).");
    composer = el("div", { class: "composer" }, el("div", { class: "crow" }, "Comment at ", timeLbl, " · ", region), ta, el("div", { class: "crow" }, post, cancel, el("span", {}, "⌘/Ctrl + Enter to post")));
    $("#player").append(composer);
    ta.focus({ preventScroll: true });
    const close = () => { composer.remove(); composer = null; draft = null; stage.classList.remove("marking"); drawPins(video.currentTime); };
    cancel.addEventListener("click", close);
    composer._region = region;
    composer._time = timeLbl;
    const submit = async () => {
      const body = ta.value.trim();
      if (!body) { ta.focus(); return; }
      post.disabled = true;
      try {
        const res = await api("POST", `/api/v/${v.id}/comments`, { t: draft.t, x: draft.x, y: draft.y, body });
        comments = [...comments, res.comment].sort((a, b) => a.t - b.t);
        close();
        renderComments();
        toast("Comment added. Your agent sees it with `retake feedback`.");
      } catch (e) { toast(e.message); post.disabled = false; }
    };
    post.addEventListener("click", submit);
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(); if (e.key === "Escape") close(); });
  }
  addBtn?.addEventListener("click", openComposer);
  document.addEventListener("keydown", (e) => { if (e.key === "c" && !e.target.closest("textarea, input, select") && addBtn) { e.preventDefault(); openComposer(); } });
  stage.addEventListener("click", (e) => {
    if (!composer) { if (e.target === video) video.paused ? video.play() : video.pause(); return; }
    const cr = contentRect();
    const x = (e.clientX - cr.left) / cr.width, y = (e.clientY - cr.top) / cr.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    draft.x = Math.round(x * 1000) / 1000;
    draft.y = Math.round(y * 1000) / 1000;
    draft.t = video.currentTime;
    composer._time.textContent = fmt(draft.t);
    composer._region.textContent = "Spot marked. Click again to move it.";
    drawPins(video.currentTime);
  });
  video.addEventListener("seeked", () => { if (draft && composer) { draft.t = video.currentTime; composer._time.textContent = fmt(draft.t); } });
}

function filesTab(d) {
  const list = $("#files"), viewer = $("#viewer");
  if (!list) return;
  for (const f of d.files) {
    const li = el("li", {}, el("span", { class: "path" }, f.path), el("span", { class: "sz" }, bytes(f.size)));
    li.addEventListener("click", async () => {
      $$("li", list).forEach((x) => x.classList.toggle("on", x === li));
      const url = fileUrl(d.version.id, f.path);
      if (IMG.test(f.path) && !/\.svg$/i.test(f.path)) return viewer.replaceChildren(el("img", { src: url, alt: f.path }));
      if (/\.(mp4|webm|mov)$/i.test(f.path)) return viewer.replaceChildren(el("p", { class: "muted" }, "Video file · ", el("a", { href: url }, "open")));
      if (/\.(mp3|wav|m4a|ogg|aac)$/i.test(f.path)) return viewer.replaceChildren(el("p", { class: "muted" }, "Audio file · ", el("a", { href: url }, "open")));
      if (BINARY.test(f.path) || f.size > 2_000_000) return viewer.replaceChildren(el("p", { class: "muted" }, `Binary or large file (${bytes(f.size)}) · `, el("a", { href: url }, "download")));
      viewer.replaceChildren(el("p", { class: "muted" }, "Loading…"));
      const text = await fetch(url).then((r) => r.text());
      const pre = el("pre");
      for (const line of text.split(/\r?\n/)) pre.append(el("span", { class: "dl" }, line));
      viewer.replaceChildren(pre);
    });
    list.append(li);
  }
}

// ── compare page ─────────────────────────────────────────────────────────────
function comparePage() {
  const d = pageData();
  const va = $("#va"), vb = $("#vb");
  changesList($("#changes"), $("#diff"), d.changes, d.a.id, d.b.id);
  const master = vb || va;
  if (!master) return;
  const vids = [va, vb].filter(Boolean);
  const audioSel = $("#audioFrom");
  const applyAudio = () => {
    if (va) va.muted = audioSel.value !== "a";
    if (vb) vb.muted = audioSel.value !== "b";
  };
  audioSel?.addEventListener("change", applyAudio);
  $("#play")?.addEventListener("click", applyAudio, { capture: true });
  transport({ videos: vids, master, fps: d.b.render?.fps || d.a.render?.fps, scenes: d.scenes, duration: Math.max(d.a.render?.duration || 0, d.b.render?.duration || 0) });
  const box = $("#compare"), wipe = $("#wipe");
  $$(".seg button").forEach((b) => b.addEventListener("click", () => {
    $$(".seg button").forEach((x) => x.classList.toggle("on", x === b));
    box.classList.toggle("wipe", b.dataset.mode === "wipe");
    box.classList.toggle("side", b.dataset.mode !== "wipe");
  }));
  wipe?.addEventListener("input", () => box.style.setProperty("--wipe", `${wipe.value}%`));
}

const pageName = document.body.dataset.page;
if (pageName === "version" && $("#page-data")) versionPage();
if (pageName === "compare") comparePage();
mountShaders();

// Docs and legal pages: highlight the section being read in the contents list.
(() => {
  const links = new Map($$("[data-toc]").map((a) => [a.dataset.toc, a]));
  if (!links.size) return;
  const mark = (id) => {
    for (const [k, a] of links) a.classList.toggle("on", k === id);
    const on = links.get(id);
    if (on && matchMedia("(max-width: 900px)").matches) on.scrollIntoView({ block: "nearest", inline: "center" });
  };
  // The current section is the last one whose top has scrolled above a line near the top.
  const secs = [...links.keys()].map((id) => document.getElementById(id)).filter(Boolean);
  let raf = 0;
  const update = () => {
    raf = 0;
    let cur = secs[0];
    for (const s of secs) if (s.getBoundingClientRect().top < 140) cur = s;
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) cur = secs[secs.length - 1];
    if (cur) mark(cur.id);
  };
  addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(update); }, { passive: true });
  addEventListener("load", update);
  update();
})();
