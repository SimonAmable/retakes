// Small shader runtime for placeholder art: <canvas class="shader" data-shader="aurora" data-seed="2">.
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

const FRAG = {
  // Domain-warped light ribbons: lime and teal over near-black. The "hero" look.
  aurora: `void main(){ vec2 uv = gl_FragCoord.xy/r; vec2 p = (gl_FragCoord.xy - 0.5*r)/r.y;
    float s = seed*1.7; float tt = t*0.06;
    vec2 q = vec2(fbm(p*1.4 + vec2(s, tt)), fbm(p*1.4 + vec2(5.2 - tt, 1.3 + s)));
    vec2 w = vec2(fbm(p*1.8 + 3.0*q + vec2(1.7, 9.2) + tt*1.5), fbm(p*1.8 + 3.0*q + vec2(8.3, 2.8) - tt));
    float f = fbm(p*1.6 + 2.6*w);
    vec3 base = vec3(0.012, 0.016, 0.02);
    vec3 lime = vec3(0.80, 1.0, 0.24), teal = vec3(0.10, 0.62, 0.58), ink = vec3(0.05, 0.10, 0.16);
    vec3 c = mix(base, ink, smoothstep(0.2, 0.7, f));
    c = mix(c, teal, smoothstep(0.45, 0.85, length(q))*0.55);
    c = mix(c, lime, pow(smoothstep(0.55, 0.95, f*w.x + 0.15), 2.2)*0.85);
    c += lime*pow(max(0.0, 1.0 - abs(p.y - 0.35*sin(p.x*2.0 + t*0.25 + s))*3.0), 6.0)*0.25;
    gl_FragColor = vec4(finish(c, gl_FragCoord.xy, uv), 1.0); }`,

  // Lumen: glossy light ribbons with iridescent tint, a bloom with an anamorphic streak,
  // drifting bokeh and a domain-warped haze. The hero frame look.
  lumen: `void main(){ vec2 uv = gl_FragCoord.xy/r; vec2 p = (gl_FragCoord.xy - 0.5*r)/r.y;
    float s = seed; float tt = t*0.07; float asp = r.x/r.y;
    vec3 lime = vec3(0.84, 1.0, 0.24), teal = vec3(0.12, 0.78, 0.72), vio = vec3(0.42, 0.34, 1.0);
    vec2 q = vec2(fbm(p*1.3 + vec2(s, tt)), fbm(p*1.3 + vec2(3.1 - tt, s + 1.7)));
    float f = fbm(p*1.6 + 2.4*q + vec2(tt*0.6, -tt));
    vec3 col = vec3(0.006, 0.008, 0.012);
    col += mix(vec3(0.03, 0.05, 0.13), vec3(0.02, 0.10, 0.09), q.x)*smoothstep(0.25, 0.9, f)*1.4;
    vec2 bc = vec2(0.22*asp + 0.04*sin(t*0.13 + s), 0.17);
    float bl = length((p - bc)*vec2(0.8, 1.2));
    col += lime*0.16*exp(-bl*4.0) + teal*0.07*exp(-bl*1.6);
    col += lime*0.22*exp(-abs(p.y - bc.y)*70.0)*exp(-abs(p.x - bc.x)*1.8);
    for (int i = 0; i < 3; i++) { float fi = float(i); float x = p.x;
      float y0 = 0.04 - fi*0.17 + 0.13*sin(x*1.5 + t*0.19 + fi*1.9 + s) + 0.05*sin(x*3.4 - t*0.23 + fi*0.7);
      float th = 0.045 + 0.03*sin(x*2.1 + t*0.27 + fi*2.3 + s);
      float d = (p.y - y0)/th;
      float body = smoothstep(1.0, 0.75, abs(d));
      float nz = sqrt(max(0.0, 1.0 - d*d));
      float twist = sin(x*2.4 - t*0.35 + fi*1.7);
      float spec = pow(max(0.0, nz*0.55 + d*twist*0.45), 14.0);
      float halo = exp(-max(0.0, abs(p.y - y0) - th)*26.0);
      float k = 0.5 + 0.5*sin(x*1.2 + fi*2.1 + t*0.1);
      vec3 tint = mix(mix(vio, teal, smoothstep(0.0, 0.6, k)), lime, smoothstep(0.55, 1.0, k));
      float fade = (0.3 + 0.7*smoothstep(-0.7, 0.35, x))*(0.8 - fi*0.17);
      col += tint*(body*(0.1 + 0.5*nz*nz) + halo*0.22)*fade;
      col += vec3(1.0)*spec*body*0.65*fade;
    }
    for (int i = 0; i < 9; i++) { float fi = float(i);
      vec2 bp = vec2((h21(vec2(fi, s)) - 0.5)*asp, fract(h21(vec2(s, fi*1.7)) + t*0.012*(0.5 + h21(vec2(fi)))) * 1.3 - 0.65);
      float rad = 0.015 + 0.045*h21(vec2(fi*3.1, s + 2.0));
      float dd = length(p - bp);
      float disc = smoothstep(rad, rad*0.8, dd);
      float ring = smoothstep(rad*0.7, rad*0.95, dd)*disc;
      col += mix(teal, lime, h21(vec2(fi, 9.0)))*(disc*0.045 + ring*0.06);
    }
    col = 1.0 - exp(-col*1.35);
    gl_FragColor = vec4(finish(col, gl_FragCoord.xy, uv), 1.0); }`,

  // Folded silk: interfering sines with soft specular, cool violet and blue.
  silk: `void main(){ vec2 uv = gl_FragCoord.xy/r; vec2 p = (gl_FragCoord.xy - 0.5*r)/r.y*2.2;
    float s = seed; float tt = t*0.18;
    float a = sin(p.x*1.3 + sin(p.y*1.7 + tt + s)*1.4 + tt*0.7);
    float b = sin(p.y*1.1 - sin(p.x*2.1 - tt*0.8 + s*2.0)*1.2 - tt*0.5);
    float h = a*0.55 + b*0.45;
    vec3 n = normalize(vec3(dFdx(h)*r.y*0.35, dFdy(h)*r.y*0.35, 1.0));
    float spec = pow(max(0.0, dot(n, normalize(vec3(0.4, 0.6, 0.8)))), 18.0);
    vec3 deep = vec3(0.03, 0.03, 0.07), vio = vec3(0.40, 0.30, 0.85), sky = vec3(0.35, 0.65, 1.0);
    vec3 c = mix(deep, vio, smoothstep(-0.9, 0.9, h)*0.55);
    c = mix(c, sky, smoothstep(0.35, 1.0, h)*0.35) + spec*vec3(0.85, 0.9, 1.0)*0.55;
    gl_FragColor = vec4(finish(c, gl_FragCoord.xy, uv), 1.0); }`,

  // Embers: rising warm noise with bright sparks.
  ember: `void main(){ vec2 uv = gl_FragCoord.xy/r; vec2 p = (gl_FragCoord.xy - 0.5*r)/r.y;
    float s = seed*3.1; float tt = t*0.22;
    float f = fbm(vec2(p.x*2.2 + s, p.y*1.6 - tt*1.4)) ;
    float g = fbm(vec2(p.x*4.5 - s, p.y*3.0 - tt*2.2));
    float heat = smoothstep(0.35, 0.95, f*0.7 + g*0.5 - (uv.y - 0.15)*0.45);
    vec3 c = vec3(0.02, 0.012, 0.012);
    c = mix(c, vec3(0.45, 0.07, 0.12), heat);
    c = mix(c, vec3(1.0, 0.42, 0.12), pow(heat, 2.4));
    c = mix(c, vec3(1.0, 0.85, 0.55), pow(heat, 6.0));
    vec2 cell = floor(vec2(p.x*22.0, p.y*22.0 - t*2.2));
    float spark = step(0.985, h21(cell + s)) * smoothstep(0.5, 0.0, length(fract(vec2(p.x*22.0, p.y*22.0 - t*2.2)) - 0.5));
    c += vec3(1.0, 0.6, 0.25)*spark*0.9;
    gl_FragColor = vec4(finish(c, gl_FragCoord.xy, uv), 1.0); }`,

  // Glass orb: lit sphere with a slow inner swirl and a soft halo.
  orb: `void main(){ vec2 uv = gl_FragCoord.xy/r; vec2 p = (gl_FragCoord.xy - 0.5*r)/r.y;
    float s = seed; vec2 c0 = vec2(0.22*cos(s), 0.04); float R = 0.27;
    vec2 d = p - c0; float l = length(d);
    vec3 col = vec3(0.012, 0.016, 0.014) + vec3(0.55, 0.9, 0.2)*0.08*exp(-l*3.0);
    if (l < R) {
      vec3 n = vec3(d/R, sqrt(max(0.0, 1.0 - dot(d, d)/(R*R))));
      float swirl = fbm(n.xy*2.5 + vec2(t*0.15, -t*0.11) + s);
      vec3 inner = mix(vec3(0.15, 0.55, 0.25), vec3(0.85, 1.0, 0.3), smoothstep(0.3, 0.8, swirl + n.y*0.3));
      float diff = max(0.0, dot(n, normalize(vec3(-0.4, 0.6, 0.7))));
      float rim = pow(1.0 - n.z, 2.5);
      float spec = pow(max(0.0, dot(reflect(-normalize(vec3(-0.4, 0.6, 0.7)), n), vec3(0, 0, 1))), 40.0);
      col = inner*(0.35 + 0.75*diff) + rim*vec3(0.7, 1.0, 0.5)*0.6 + spec*0.9;
    } else {
      col += vec3(0.7, 1.0, 0.3)*0.35*exp(-(l - R)*18.0);
    }
    gl_FragColor = vec4(finish(col, gl_FragCoord.xy, uv), 1.0); }`,

  // Caustics: two drifting Voronoi edge networks, like light through water, cyan on deep blue.
  caustics: `float vor(vec2 p, float t){ vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y));
        vec2 o = vec2(h21(i + g), h21(i + g + 17.3)); o = 0.5 + 0.45*sin(t + 6.2831*o);
        float d = length(g + o - f); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; } }
      return d2 - d1; }
    void main(){ vec2 uv = gl_FragCoord.xy/r; vec2 p = (gl_FragCoord.xy - 0.5*r)/r.y*3.2 + seed*4.0;
    float e1 = vor(p, t*0.6), e2 = vor(p*1.6 + 3.1, t*0.8 + 1.0);
    float l = pow(smoothstep(0.35, 0.0, e1), 3.0)*0.8 + pow(smoothstep(0.3, 0.0, e2), 3.0)*0.5;
    vec3 col = vec3(0.01, 0.035, 0.06) + vec3(0.1, 0.35, 0.45)*(1.0 - uv.y)*0.25;
    col += vec3(0.35, 0.85, 0.95)*l*0.6 + vec3(0.8, 1.0, 0.3)*pow(l, 3.0)*0.3;
    gl_FragColor = vec4(finish(col, gl_FragCoord.xy, uv), 1.0); }`,

  // Waveform field: horizontal audio-like bands, for the "agents can watch" art.
  bands: `void main(){ vec2 uv = gl_FragCoord.xy/r; float s = seed; float tt = t*0.5;
    float y = uv.y*14.0; float row = floor(y); float fy = fract(y);
    float amp = fbm(vec2(uv.x*6.0 + row*3.1 + s, tt + row*0.4));
    float bar = smoothstep(0.5, 0.48, abs(fy - 0.5)/max(0.05, amp*0.95));
    vec3 a = vec3(0.80, 1.0, 0.24), b = vec3(0.12, 0.55, 0.65);
    vec3 col = vec3(0.012, 0.016, 0.02) + mix(b, a, amp)*bar*0.55;
    col += a*0.25*smoothstep(0.012, 0.0, abs(uv.x - fract(t*0.05 + s*0.1)));
    gl_FragColor = vec4(finish(col, gl_FragCoord.xy, uv), 1.0); }`,

  // Quiet film grain over a dim vignette, for empty states.
  mono: `void main(){ vec2 uv = gl_FragCoord.xy/r; vec2 p = (gl_FragCoord.xy - 0.5*r)/r.y;
    float f = fbm(p*2.0 + vec2(t*0.03, seed));
    vec3 col = vec3(0.05, 0.055, 0.06) + vec3(0.06)*f;
    gl_FragColor = vec4(finish(col, gl_FragCoord.xy, uv), 1.0); }`,
};


// ── CPU fallback ──────────────────────────────────────────────────────────────
// Some browsers run with WebGL off (no GPU, blocklisted drivers, embedded views). There the
// same shaders are evaluated in JS at low resolution and the canvas is scaled up smoothly.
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
function vor(x, y, t) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  let d1 = 8, d2 = 8;
  for (let gy = -1; gy <= 1; gy++) for (let gx = -1; gx <= 1; gx++) {
    const ox = 0.5 + 0.45 * Math.sin(t + 6.2831 * h21(ix + gx, iy + gy)), oy = 0.5 + 0.45 * Math.sin(t + 6.2831 * h21(ix + gx + 17.3, iy + gy + 17.3));
    const d = Math.hypot(gx + ox - fx, gy + oy - fy);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return d2 - d1;
}
const set = (o, r, g, b) => { o[0] = r; o[1] = g; o[2] = b; };
const mix3 = (o, r, g, b, k) => { o[0] += (r - o[0]) * k; o[1] += (g - o[1]) * k; o[2] += (b - o[2]) * k; };
const add3 = (o, r, g, b, k) => { o[0] += r * k; o[1] += g * k; o[2] += b * k; };

const CPU = {
  aurora(px, py, ux, uy, t, s0, asp, o) {
    const s = s0 * 1.7, tt = t * 0.06;
    const qx = fbm(px * 1.4 + s, py * 1.4 + tt), qy = fbm(px * 1.4 + 5.2 - tt, py * 1.4 + 1.3 + s);
    const wx = fbm(px * 1.8 + 3 * qx + 1.7 + tt * 1.5, py * 1.8 + 3 * qy + 9.2 + tt * 1.5);
    const wy = fbm(px * 1.8 + 3 * qx + 8.3 - tt, py * 1.8 + 3 * qy + 2.8 - tt);
    const f = fbm(px * 1.6 + 2.6 * wx, py * 1.6 + 2.6 * wy);
    set(o, 0.012, 0.016, 0.02);
    mix3(o, 0.05, 0.1, 0.16, ss(0.2, 0.7, f));
    mix3(o, 0.1, 0.62, 0.58, ss(0.45, 0.85, Math.hypot(qx, qy)) * 0.55);
    mix3(o, 0.8, 1, 0.24, Math.pow(ss(0.55, 0.95, f * wx + 0.15), 2.2) * 0.85);
    add3(o, 0.8, 1, 0.24, Math.pow(Math.max(0, 1 - Math.abs(py - 0.35 * Math.sin(px * 2 + t * 0.25 + s)) * 3), 6) * 0.25);
  },
  silk(px, py, ux, uy, t, s, asp, o) {
    px *= 2.2; py *= 2.2;
    const tt = t * 0.18;
    const H = (x, y) => Math.sin(x * 1.3 + Math.sin(y * 1.7 + tt + s) * 1.4 + tt * 0.7) * 0.55 + Math.sin(y * 1.1 - Math.sin(x * 2.1 - tt * 0.8 + s * 2) * 1.2 - tt * 0.5) * 0.45;
    const h = H(px, py), e = 0.01;
    let nx = ((H(px + e, py) - h) / e) * 0.77, ny = ((H(px, py + e) - h) / e) * 0.77, nz = 1;
    const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
    const spec = Math.pow(Math.max(0, (nx * 0.4 + ny * 0.6 + nz * 0.8) / 1.077), 18);
    set(o, 0.03, 0.03, 0.07);
    mix3(o, 0.4, 0.3, 0.85, ss(-0.9, 0.9, h) * 0.55);
    mix3(o, 0.35, 0.65, 1, ss(0.35, 1, h) * 0.35);
    add3(o, 0.85, 0.9, 1, spec * 0.55);
  },
  ember(px, py, ux, uy, t, s0, asp, o) {
    const s = s0 * 3.1, tt = t * 0.22;
    const f = fbm(px * 2.2 + s, py * 1.6 - tt * 1.4), g = fbm(px * 4.5 - s, py * 3 - tt * 2.2);
    const heat = ss(0.35, 0.95, f * 0.7 + g * 0.5 - (uy - 0.15) * 0.45);
    set(o, 0.02, 0.012, 0.012);
    mix3(o, 0.45, 0.07, 0.12, heat);
    mix3(o, 1, 0.42, 0.12, Math.pow(heat, 2.4));
    mix3(o, 1, 0.85, 0.55, Math.pow(heat, 6));
    const gx = px * 22, gy = py * 22 - t * 2.2;
    const spark = (h21(Math.floor(gx) + s, Math.floor(gy) + s) >= 0.985 ? 1 : 0) * ss(0.5, 0, Math.hypot(fract(gx) - 0.5, fract(gy) - 0.5));
    add3(o, 1, 0.6, 0.25, spark * 0.9);
  },
  orb(px, py, ux, uy, t, s, asp, o) {
    const R = 0.27, dx = px - 0.22 * Math.cos(s), dy = py - 0.04, l = Math.hypot(dx, dy);
    set(o, 0.012, 0.016, 0.014);
    add3(o, 0.55, 0.9, 0.2, 0.08 * Math.exp(-l * 3));
    if (l < R) {
      const nx = dx / R, ny = dy / R, nz = Math.sqrt(Math.max(0, 1 - (l * l) / (R * R)));
      const sw = fbm(nx * 2.5 + t * 0.15 + s, ny * 2.5 - t * 0.11 + s);
      const k = ss(0.3, 0.8, sw + ny * 0.3);
      const ir = mix(0.15, 0.85, k), ig = mix(0.55, 1, k), ib = mix(0.25, 0.3, k);
      const Lx = -0.4 / 1.005, Ly = 0.6 / 1.005, Lz = 0.7 / 1.005;
      const nd = nx * Lx + ny * Ly + nz * Lz, diff = Math.max(0, nd), rim = Math.pow(1 - nz, 2.5);
      const spec = Math.pow(Math.max(0, -Lz + 2 * nd * nz), 40);
      const m = 0.35 + 0.75 * diff;
      set(o, ir * m + rim * 0.42 + spec * 0.9, ig * m + rim * 0.6 + spec * 0.9, ib * m + rim * 0.3 + spec * 0.9);
    } else add3(o, 0.7, 1, 0.3, 0.35 * Math.exp(-(l - R) * 18));
  },
  caustics(px, py, ux, uy, t, s, asp, o) {
    px = px * 3.2 + s * 4; py = py * 3.2 + s * 4;
    const e1 = vor(px, py, t * 0.6), e2 = vor(px * 1.6 + 3.1, py * 1.6 + 3.1, t * 0.8 + 1);
    const l = Math.pow(ss(0.35, 0, e1), 3) * 0.8 + Math.pow(ss(0.3, 0, e2), 3) * 0.5, l3 = l * l * l * 0.3, g = (1 - uy) * 0.25;
    set(o, 0.01 + 0.1 * g + 0.35 * l * 0.6 + 0.8 * l3, 0.035 + 0.35 * g + 0.85 * l * 0.6 + l3, 0.06 + 0.45 * g + 0.95 * l * 0.6 + 0.3 * l3);
  },
  bands(px, py, ux, uy, t, s, asp, o) {
    const y = uy * 14, row = Math.floor(y), fy = y - row;
    const amp = fbm(ux * 6 + row * 3.1 + s, t * 0.5 + row * 0.4);
    const bar = ss(0.5, 0.48, Math.abs(fy - 0.5) / Math.max(0.05, amp * 0.95)) * 0.55;
    set(o, 0.012 + mix(0.12, 0.8, amp) * bar, 0.016 + mix(0.55, 1, amp) * bar, 0.02 + mix(0.65, 0.24, amp) * bar);
    add3(o, 0.8, 1, 0.24, 0.25 * ss(0.012, 0, Math.abs(ux - fract(t * 0.05 + s * 0.1))));
  },
  mono(px, py, ux, uy, t, s, asp, o) {
    const f = fbm(px * 2 + t * 0.03, py * 2 + s);
    set(o, 0.05 + 0.06 * f, 0.055 + 0.06 * f, 0.06 + 0.06 * f);
  },
  lumen(px, py, ux, uy, t, s, asp, o) {
    const tt = t * 0.07;
    const qx = fbm(px * 1.3 + s, py * 1.3 + tt), qy = fbm(px * 1.3 + 3.1 - tt, py * 1.3 + s + 1.7);
    const f = fbm(px * 1.6 + 2.4 * qx + tt * 0.6, py * 1.6 + 2.4 * qy - tt);
    const hz = ss(0.25, 0.9, f) * 1.4;
    set(o, 0.006 + mix(0.03, 0.02, qx) * hz, 0.008 + mix(0.05, 0.1, qx) * hz, 0.012 + mix(0.13, 0.09, qx) * hz);
    const bx = 0.22 * asp + 0.04 * Math.sin(t * 0.13 + s), by = 0.17;
    const bl = Math.hypot((px - bx) * 0.8, (py - by) * 1.2);
    add3(o, 0.84, 1, 0.24, 0.16 * Math.exp(-bl * 4));
    add3(o, 0.12, 0.78, 0.72, 0.07 * Math.exp(-bl * 1.6));
    add3(o, 0.84, 1, 0.24, 0.22 * Math.exp(-Math.abs(py - by) * 70) * Math.exp(-Math.abs(px - bx) * 1.8));
    for (let i = 0; i < 3; i++) {
      const y0 = 0.04 - i * 0.17 + 0.13 * Math.sin(px * 1.5 + t * 0.19 + i * 1.9 + s) + 0.05 * Math.sin(px * 3.4 - t * 0.23 + i * 0.7);
      const th = 0.045 + 0.03 * Math.sin(px * 2.1 + t * 0.27 + i * 2.3 + s);
      const d = (py - y0) / th;
      const body = ss(1, 0.75, Math.abs(d)), nz = Math.sqrt(Math.max(0, 1 - d * d));
      const tw = Math.sin(px * 2.4 - t * 0.35 + i * 1.7);
      const spec = Math.pow(Math.max(0, nz * 0.55 + d * tw * 0.45), 14);
      const halo = Math.exp(-Math.max(0, Math.abs(py - y0) - th) * 26);
      const k = 0.5 + 0.5 * Math.sin(px * 1.2 + i * 2.1 + t * 0.1);
      const a = ss(0, 0.6, k), b = ss(0.55, 1, k);
      const tr = mix(mix(0.42, 0.12, a), 0.84, b), tg = mix(mix(0.34, 0.78, a), 1, b), tb = mix(mix(1, 0.72, a), 0.24, b);
      const fade = (0.3 + 0.7 * ss(-0.7, 0.35, px)) * (0.8 - i * 0.17);
      const amt = (body * (0.1 + 0.5 * nz * nz) + halo * 0.22) * fade, sp = spec * body * 0.65 * fade;
      o[0] += tr * amt + sp; o[1] += tg * amt + sp; o[2] += tb * amt + sp;
    }
    for (let i = 0; i < 9; i++) {
      const bpx = (h21(i, s) - 0.5) * asp, bpy = fract(h21(s, i * 1.7) + t * 0.012 * (0.5 + h21(i, i))) * 1.3 - 0.65;
      const rad = 0.015 + 0.045 * h21(i * 3.1, s + 2), dd = Math.hypot(px - bpx, py - bpy);
      const disc = ss(rad, rad * 0.8, dd), ring = ss(rad * 0.7, rad * 0.95, dd) * disc;
      const m = h21(i, 9), k = disc * 0.045 + ring * 0.06;
      add3(o, mix(0.12, 0.84, m), mix(0.78, 1, m), mix(0.72, 0.24, m), k);
    }
    o[0] = 1 - Math.exp(-o[0] * 1.35); o[1] = 1 - Math.exp(-o[1] * 1.35); o[2] = 1 - Math.exp(-o[2] * 1.35);
  },
};

function drawCPU(c, tg, time) {
  const cw = c.clientWidth || 300, ch = c.clientHeight || 150;
  const budget = tg.name === "lumen" ? 26000 : 15000;
  const sc = Math.min(1, Math.sqrt(budget / (cw * ch)));
  const w = Math.max(2, Math.round(cw * sc)), h = Math.max(2, Math.round(ch * sc));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; tg.img = null; }
  const img = (tg.img ||= tg.ctx.createImageData(w, h)), px = img.data;
  const fn = CPU[tg.name] ?? CPU.mono, o = [0, 0, 0], asp = w / h, s = tg.seed, d = tg.dim * 255;
  let k = 0;
  for (let j = 0; j < h; j++) {
    const fy = h - j - 0.5, uy = fy / h, py = (fy - 0.5 * h) / h;
    for (let i = 0; i < w; i++, k += 4) {
      const fx = i + 0.5, ux = fx / w;
      fn((fx - 0.5 * w) / h, py, ux, uy, time, s, asp, o);
      const v = ss(1.25, 0.25, Math.hypot(ux - 0.5, uy - 0.5) * 1.35), m = 0.55 + 0.45 * v, g = (h21(fx, fy) - 0.5) * 0.03;
      px[k] = clamp((o[0] * m + g) * d, 0, 255); px[k + 1] = clamp((o[1] * m + g) * d, 0, 255); px[k + 2] = clamp((o[2] * m + g) * d, 0, 255); px[k + 3] = 255;
    }
  }
  tg.ctx.putImageData(img, 0, 0);
  c.classList.add("live");
}

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
let gl = null, glCanvas = null, mode = null; // "gl" | "cpu"
const programs = {};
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

function program(name) {
  if (programs[name] !== undefined) return programs[name];
  const src = FRAG[name] ?? FRAG.mono;
  const ext = name === "silk" ? "#extension GL_OES_standard_derivatives : enable\n" : "";
  const sh = (type, code) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, code);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn("shader", name, gl.getShaderInfoLog(s)); return null; }
    return s;
  };
  const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, ext + HEAD + src);
  if (!vs || !fs) return (programs[name] = null);
  const p = gl.createProgram();
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return (programs[name] = null);
  programs[name] = { p, loc: { r: gl.getUniformLocation(p, "r"), t: gl.getUniformLocation(p, "t"), seed: gl.getUniformLocation(p, "seed"), dim: gl.getUniformLocation(p, "dim") }, a: gl.getAttribLocation(p, "p") };
  return programs[name];
}

function sizeOf(c) {
  const dpr = Math.min(window.devicePixelRatio || 1, innerWidth < 700 ? 1 : 1.5);
  const w = Math.max(2, Math.min(1100, Math.round(c.clientWidth * dpr)));
  const h = Math.max(2, Math.min(700, Math.round(c.clientHeight * dpr)));
  return [w, h];
}

function draw(c, tg, time) {
  if (mode === "cpu") return drawCPU(c, tg, time);
  const pr = program(tg.name);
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
