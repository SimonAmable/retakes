// Line diff (LCS after trimming the shared head and tail), printed as unified hunks.
export function lineDiff(aText, bText, maxCells = 4_000_000) {
  const A = aText.split(/\r?\n/);
  const B = bText.split(/\r?\n/);
  let start = 0;
  while (start < A.length && start < B.length && A[start] === B[start]) start++;
  let endA = A.length;
  let endB = B.length;
  while (endA > start && endB > start && A[endA - 1] === B[endB - 1]) {
    endA--;
    endB--;
  }
  const a = A.slice(start, endA);
  const b = B.slice(start, endB);
  const n = a.length;
  const m = b.length;
  if (n * m > maxCells) return null;
  const W = m + 1;
  const L = new Uint32Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      L[i * W + j] = a[i] === b[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
  const ops = [];
  for (let k = 0; k < start; k++) ops.push([" ", A[k]]);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push([" ", a[i++]]);
      j++;
    } else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) ops.push(["-", a[i++]]);
    else ops.push(["+", b[j++]]);
  }
  while (i < n) ops.push(["-", a[i++]]);
  while (j < m) ops.push(["+", b[j++]]);
  for (let k = endA; k < A.length; k++) ops.push([" ", A[k]]);
  return ops;
}

export function countOps(ops) {
  let add = 0;
  let del = 0;
  for (const [t] of ops) {
    if (t === "+") add++;
    else if (t === "-") del++;
  }
  return { add, del };
}

export function hunks(ops, context = 3) {
  const out = [];
  let ai = 1;
  let bi = 1;
  const pos = ops.map(([t]) => {
    const p = [ai, bi];
    if (t !== "+") ai++;
    if (t !== "-") bi++;
    return p;
  });
  const changes = [];
  ops.forEach(([t], i) => {
    if (t !== " ") changes.push(i);
  });
  if (!changes.length) return out;
  const groups = [];
  let gs = changes[0];
  let ge = changes[0];
  for (const i of changes.slice(1)) {
    if (i - ge <= context * 2 + 1) ge = i;
    else {
      groups.push([gs, ge]);
      gs = ge = i;
    }
  }
  groups.push([gs, ge]);
  for (const [s0, e0] of groups) {
    const s = Math.max(0, s0 - context);
    const e = Math.min(ops.length, e0 + context + 1);
    const slice = ops.slice(s, e);
    const aLen = slice.filter(([t]) => t !== "+").length;
    const bLen = slice.filter(([t]) => t !== "-").length;
    out.push(`@@ -${pos[s][0]},${aLen} +${pos[s][1]},${bLen} @@`);
    for (const [t, line] of slice) out.push(`${t}${line}`);
  }
  return out;
}

export function looksText(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return false;
  return true;
}
