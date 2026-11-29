// Small shader runtime for the site's art: <canvas class="shader" data-shader="aurora" data-seed="2">.
// One shared WebGL context renders every target and copies the result into each canvas, so the
// page never runs into the browser's limit on live WebGL contexts. Only visible canvases animate,
// at ~30 fps; with reduced motion each one is drawn once. Without WebGL the CSS background stays.

const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;

const HEAD = `precision highp float;
uniform vec2 r; uniform float t; uniform float seed; uniform float dim;
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), u.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++){ v += a*noise(p); p = m*p; a *= 0.5; } return v; }
float grain(vec2 fc){ return h21(fc + fract(t*7.0)*91.0) - 0.5; }
vec3 finish(vec3 c, vec2 fc, vec2 uv){
  float v = smoothstep(1.25, 0.25, length(uv - 0.5)*1.35);   // vignette
  c *= mix(0.55, 1.0, v); c += grain(fc)*0.035; return c*dim; }
`;

// One shader, remixed. Every canvas runs "lumen" (glossy light ribbons, a bloom with an
// anamorphic streak, drifting bokeh, warped haze); data-shader picks a preset that changes the
// framing and balance, so the whole site shares one look.
//   zoom, angle (rad), speed, bloomX (× aspect), tone (-1 violet … +1 lime), bloom, spacing, bokeh, sat
const PRESETS = {
  lumen:    [1.0,  0.0,  1.0,  0.22,  0.0,  1.0, 0.17, 1.0, 1.0],  // the hero
  aurora:   [0.8, -0.35, 0.8, -0.25,  0.3,  0.8, 0.22, 0.6, 1.0],
  silk:     [1.6,  0.5,  0.7,  0.30, -0.4,  0.6, 0.12, 0.8, 1.0],
  ember:    [1.3, -0.9,  1.2,  0.10,  0.45, 1.2, 0.20, 1.4, 1.0],
  orb:      [0.7,  0.2,  0.6,  0.00,  0.1,  1.6, 0.25, 0.5, 1.0],
  caustics: [2.2,  1.2,  0.9, -0.20, -0.15, 0.5, 0.10, 1.2, 1.0],
  bands:    [1.8,  0.0,  1.4,  0.35,  0.2,  0.7, 0.09, 0.3, 1.0],
  mono:     [1.0,  0.3,  0.5,  0.00, -0.2,  0.35, 0.20, 0.3, 0.15], // empty states: nearly grey
};
const presetOf = (name) => PRESETS[name] ?? PRESETS.lumen;

const FRAG = `uniform vec4 u1; uniform vec4 u2; uniform float sat;
void main(){ vec2 uv = gl_FragCoord.xy/r; vec2 p0 = (gl_FragCoord.xy - 0.5*r)/r.y;
  float ca = cos(u1.y), sa = sin(u1.y);
  vec2 p = mat2(ca, sa, -sa, ca)*p0*u1.x;
  float s = seed; float T = t*u1.z; float tt = T*0.07; float asp = r.x/r.y;
  vec3 lime = vec3(0.84, 1.0, 0.24), teal = vec3(0.12, 0.78, 0.72), vio = vec3(0.42, 0.34, 1.0);
  vec2 q = vec2(fbm(p*1.3 + vec2(s, tt)), fbm(p*1.3 + vec2(3.1 - tt, s + 1.7)));
  float f = fbm(p*1.6 + 2.4*q + vec2(tt*0.6, -tt));
  vec3 col = vec3(0.006, 0.008, 0.012);
  col += mix(vec3(0.03, 0.05, 0.13), vec3(0.02, 0.10, 0.09), q.x)*smoothstep(0.25, 0.9, f)*1.4;
  vec2 bc = vec2(u1.w*asp + 0.04*sin(T*0.13 + s), 0.17);
  float bl = length((p0 - bc)*vec2(0.8, 1.2));
  col += (lime*0.16*exp(-bl*4.0) + teal*0.07*exp(-bl*1.6))*u2.y;
  col += lime*0.22*exp(-abs(p0.y - bc.y)*70.0)*exp(-abs(p0.x - bc.x)*1.8)*u2.y;
  for (int i = 0; i < 3; i++) { float fi = float(i); float x = p.x;
    float y0 = 0.04 - fi*u2.z + 0.13*sin(x*1.5 + T*0.19 + fi*1.9 + s) + 0.05*sin(x*3.4 - T*0.23 + fi*0.7);
    float th = 0.045 + 0.03*sin(x*2.1 + T*0.27 + fi*2.3 + s);
    float d = (p.y - y0)/th;
    float body = smoothstep(1.0, 0.75, abs(d));
    float nz = sqrt(max(0.0, 1.0 - d*d));
    float twist = sin(x*2.4 - T*0.35 + fi*1.7);
    float spec = pow(max(0.0, nz*0.55 + d*twist*0.45), 14.0);
    float halo = exp(-max(0.0, abs(p.y - y0) - th)*26.0);
    float k = clamp(0.5 + 0.5*sin(x*1.2 + fi*2.1 + T*0.1) + u2.x*0.5, 0.0, 1.0);
    vec3 tint = mix(mix(vio, teal, smoothstep(0.0, 0.6, k)), lime, smoothstep(0.55, 1.0, k));
    float fade = (0.3 + 0.7*smoothstep(-0.7, 0.35, x))*(0.8 - fi*0.17);
    col += tint*(body*(0.1 + 0.5*nz*nz) + halo*0.22)*fade;
    col += vec3(1.0)*spec*body*0.65*fade;
  }
  for (int i = 0; i < 9; i++) { float fi = float(i);
    vec2 bp = vec2((h21(vec2(fi, s)) - 0.5)*asp, fract(h21(vec2(s, fi*1.7)) + T*0.012*(0.5 + h21(vec2(fi)))) * 1.3 - 0.65);
    float rad = 0.015 + 0.045*h21(vec2(fi*3.1, s + 2.0));
    float dd = length(p0 - bp);
    float disc = smoothstep(rad, rad*0.8, dd);
    float ring = smoothstep(rad*0.7, rad*0.95, dd)*disc;
    col += mix(teal, lime, h21(vec2(fi, 9.0)))*(disc*0.045 + ring*0.06)*u2.w;
  }
  col = 1.0 - exp(-col*1.35);
  col = mix(vec3(dot(col, vec3(0.299, 0.587, 0.114))), col, sat);
  gl_FragColor = vec4(finish(col, gl_FragCoord.xy, uv), 1.0); }`;

// ── CPU fallback ──────────────────────────────────────────────────────────────
// Some browsers run with WebGL off (no GPU, blocklisted drivers, embedded views). There the
// same shader is evaluated in JS at low resolution and the canvas is scaled up smoothly.
// Each canvas is drawn once; the lumen hero keeps moving at ~9 fps.
const fract = (x) => x - Math.floor(x);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const ss = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, k) => a + (b - a) * k;
function h21(x, y) {
  let a = fract(x * 123.34), b = fract(y * 456.21);
  const d = a * (a + 45.32) + b * (b + 45.32);
  a += d; b += d;
  return fract(a * b);
}
function noise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  return mix(mix(h21(ix, iy), h21(ix + 1, iy), ux), mix(h21(ix, iy + 1), h21(ix + 1, iy + 1), ux), uy);
}
function fbm(x, y) {
  let v = 0, a = 0.5;
  for (let i = 0; i < 5; i++) { v += a * noise(x, y); const nx = 1.6 * x - 1.2 * y; y = 1.2 * x + 1.6 * y; x = nx; a *= 0.5; }
  return v;
}

const set = (o, r, g, b) => { o[0] = r; o[1] = g; o[2] = b; };
const add3 = (o, r, g, b, k) => { o[0] += r * k; o[1] += g * k; o[2] += b * k; };

// The same shader in JS, for browsers with WebGL off.
function lumenCPU(qx0, qy0, t, s, asp, P, o) {
  const [zoom, angle, speed, bloomX, tone, bloom, spacing, bokeh, sat] = P;
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const px = (ca * qx0 - sa * qy0) * zoom, py = (sa * qx0 + ca * qy0) * zoom;
  const T = t * speed, tt = T * 0.07;
  const qx = fbm(px * 1.3 + s, py * 1.3 + tt), qy = fbm(px * 1.3 + 3.1 - tt, py * 1.3 + s + 1.7);
  const f = fbm(px * 1.6 + 2.4 * qx + tt * 0.6, py * 1.6 + 2.4 * qy - tt);
  const hz = ss(0.25, 0.9, f) * 1.4;
  set(o, 0.006 + mix(0.03, 0.02, qx) * hz, 0.008 + mix(0.05, 0.1, qx) * hz, 0.012 + mix(0.13, 0.09, qx) * hz);
  const bx = bloomX * asp + 0.04 * Math.sin(T * 0.13 + s), by = 0.17;
  const bl = Math.hypot((qx0 - bx) * 0.8, (qy0 - by) * 1.2);
  add3(o, 0.84, 1, 0.24, 0.16 * Math.exp(-bl * 4) * bloom);
  add3(o, 0.12, 0.78, 0.72, 0.07 * Math.exp(-bl * 1.6) * bloom);
  add3(o, 0.84, 1, 0.24, 0.22 * Math.exp(-Math.abs(qy0 - by) * 70) * Math.exp(-Math.abs(qx0 - bx) * 1.8) * bloom);
  for (let i = 0; i < 3; i++) {
    const y0 = 0.04 - i * spacing + 0.13 * Math.sin(px * 1.5 + T * 0.19 + i * 1.9 + s) + 0.05 * Math.sin(px * 3.4 - T * 0.23 + i * 0.7);
    const th = 0.045 + 0.03 * Math.sin(px * 2.1 + T * 0.27 + i * 2.3 + s);
    const d = (py - y0) / th;
    const body = ss(1, 0.75, Math.abs(d)), nz = Math.sqrt(Math.max(0, 1 - d * d));
    const tw = Math.sin(px * 2.4 - T * 0.35 + i * 1.7);
    const spec = Math.pow(Math.max(0, nz * 0.55 + d * tw * 0.45), 14);
    const halo = Math.exp(-Math.max(0, Math.abs(py - y0) - th) * 26);
    const k = clamp(0.5 + 0.5 * Math.sin(px * 1.2 + i * 2.1 + T * 0.1) + tone * 0.5, 0, 1);
    const a = ss(0, 0.6, k), b = ss(0.55, 1, k);
    const tr = mix(mix(0.42, 0.12, a), 0.84, b), tg = mix(mix(0.34, 0.78, a), 1, b), tb = mix(mix(1, 0.72, a), 0.24, b);
    const fade = (0.3 + 0.7 * ss(-0.7, 0.35, px)) * (0.8 - i * 0.17);
    const amt = (body * (0.1 + 0.5 * nz * nz) + halo * 0.22) * fade, sp = spec * body * 0.65 * fade;
    o[0] += tr * amt + sp; o[1] += tg * amt + sp; o[2] += tb * amt + sp;
  }
  for (let i = 0; i < 9; i++) {
    const bpx = (h21(i, s) - 0.5) * asp, bpy = fract(h21(s, i * 1.7) + T * 0.012 * (0.5 + h21(i, i))) * 1.3 - 0.65;
    const rad = 0.015 + 0.045 * h21(i * 3.1, s + 2), dd = Math.hypot(qx0 - bpx, qy0 - bpy);
    const disc = ss(rad, rad * 0.8, dd), ring = ss(rad * 0.7, rad * 0.95, dd) * disc;
    const m = h21(i, 9), k = (disc * 0.045 + ring * 0.06) * bokeh;
    add3(o, mix(0.12, 0.84, m), mix(0.78, 1, m), mix(0.72, 0.24, m), k);
  }
  o[0] = 1 - Math.exp(-o[0] * 1.35); o[1] = 1 - Math.exp(-o[1] * 1.35); o[2] = 1 - Math.exp(-o[2] * 1.35);
  const L = o[0] * 0.299 + o[1] * 0.587 + o[2] * 0.114;
  o[0] = mix(L, o[0], sat); o[1] = mix(L, o[1], sat); o[2] = mix(L, o[2], sat);
}

function drawCPU(c, tg, time) {
  const cw = c.clientWidth || 300, ch = c.clientHeight || 150;
  const budget = tg.name === "lumen" ? 26000 : 15000;
  const sc = Math.min(1, Math.sqrt(budget / (cw * ch)));
  const w = Math.max(2, Math.round(cw * sc)), h = Math.max(2, Math.round(ch * sc));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; tg.img = null; }
  const img = (tg.img ||= tg.ctx.createImageData(w, h)), px = img.data;
  const P = presetOf(tg.name), o = [0, 0, 0], asp = w / h, s = tg.seed, d = tg.dim * 255;
  let k = 0;
  for (let j = 0; j < h; j++) {
    const fy = h - j - 0.5, uy = fy / h, py = (fy - 0.5 * h) / h;
    for (let i = 0; i < w; i++, k += 4) {
      const fx = i + 0.5, ux = fx / w;
      lumenCPU((fx - 0.5 * w) / h, py, time, s, asp, P, o);
      const v = ss(1.25, 0.25, Math.hypot(ux - 0.5, uy - 0.5) * 1.35), m = 0.55 + 0.45 * v, g = (h21(fx, fy) - 0.5) * 0.03;
      px[k] = clamp((o[0] * m + g) * d, 0, 255); px[k + 1] = clamp((o[1] * m + g) * d, 0, 255); px[k + 2] = clamp((o[2] * m + g) * d, 0, 255); px[k + 3] = 255;
    }
  }
  tg.ctx.putImageData(img, 0, 0);
  c.classList.add("live");
}

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
let gl = null, glCanvas = null, mode = null; // "gl" | "cpu"
let prog; // the one compiled program (null if it failed)
const targets = new Map(); // canvas -> { ctx, name, seed, dim, visible }

function init() {
  glCanvas = document.createElement("canvas");
  gl = glCanvas.getContext("webgl", { preserveDrawingBuffer: true, antialias: false, alpha: false });
  if (!gl) return false;
  gl.getExtension("OES_standard_derivatives");
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  return true;
}

function program() {
  if (prog !== undefined) return prog;
  const sh = (type, code) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, code);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn("shader", gl.getShaderInfoLog(s)); return null; }
    return s;
  };
  const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, HEAD + FRAG);
  if (!vs || !fs) return (prog = null);
  const p = gl.createProgram();
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return (prog = null);
  const u = (n) => gl.getUniformLocation(p, n);
  prog = { p, loc: { r: u("r"), t: u("t"), seed: u("seed"), dim: u("dim"), u1: u("u1"), u2: u("u2"), sat: u("sat") }, a: gl.getAttribLocation(p, "p") };
  return prog;
}

function sizeOf(c) {
  const dpr = Math.min(window.devicePixelRatio || 1, innerWidth < 700 ? 1 : 1.5);
  const w = Math.max(2, Math.min(1100, Math.round(c.clientWidth * dpr)));
  const h = Math.max(2, Math.min(700, Math.round(c.clientHeight * dpr)));
  return [w, h];
}

function draw(c, tg, time) {
  if (mode === "cpu") return drawCPU(c, tg, time);
  const pr = program();
  if (!pr) return;
  const [w, h] = sizeOf(c);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  if (glCanvas.width < w) glCanvas.width = w;
  if (glCanvas.height < h) glCanvas.height = h;
  gl.viewport(0, 0, w, h);
  gl.useProgram(pr.p);
  gl.enableVertexAttribArray(pr.a);
  gl.vertexAttribPointer(pr.a, 2, gl.FLOAT, false, 0, 0);
  gl.uniform2f(pr.loc.r, w, h);
  gl.uniform1f(pr.loc.t, time + tg.seed * 13.0);
  gl.uniform1f(pr.loc.seed, tg.seed);
  gl.uniform1f(pr.loc.dim, tg.dim);
  const P = presetOf(tg.name);
  gl.uniform4f(pr.loc.u1, P[0], P[1], P[2], P[3]);
  gl.uniform4f(pr.loc.u2, P[4], P[5], P[6], P[7]);
  gl.uniform1f(pr.loc.sat, P[8]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  // WebGL draws bottom-up, so the w×h result sits at the bottom of the shared canvas.
  tg.ctx.drawImage(glCanvas, 0, glCanvas.height - h, w, h, 0, 0, w, h);
  c.classList.add("live");
}

const animates = (tg) => mode === "gl" || tg.name === "lumen";
let last = 0, running = false;
const start = performance.now();
function frame(now) {
  running = false;
  if (now - last >= (mode === "cpu" ? 110 : 33)) {
    last = now;
    const time = (now - start) / 1000;
    for (const [c, tg] of targets) if (tg.visible && c.isConnected && animates(tg)) draw(c, tg, time);
  }
  if ([...targets.values()].some((tg) => tg.visible && animates(tg))) { running = true; requestAnimationFrame(frame); }
}
const kick = () => { if (!running && !reduce) { running = true; requestAnimationFrame(frame); } };

const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const tg = targets.get(e.target);
    if (!tg) continue;
    tg.visible = e.isIntersecting;
    if (e.isIntersecting && (reduce || !tg.drawn)) { draw(e.target, tg, 4 + tg.seed); tg.drawn = true; }
  }
  kick();
}, { rootMargin: "120px" });

export function mountShaders(root = document) {
  const list = root.querySelectorAll("canvas.shader[data-shader]");
  if (!list.length) return;
  if (!mode) mode = init() ? "gl" : "cpu";
  for (const c of list) {
    if (targets.has(c)) continue;
    const ctx = c.getContext("2d");
    if (!ctx) continue;
    targets.set(c, { ctx, name: c.dataset.shader, seed: Number(c.dataset.seed || 1), dim: Number(c.dataset.dim || 1), visible: false, drawn: false });
    io.observe(c);
  }
}

// Redraw paused (reduced-motion) canvases when they change size.
addEventListener("resize", () => { if (reduce) for (const [c, tg] of targets) if (tg.visible) draw(c, tg, 4 + tg.seed); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) kick(); });
