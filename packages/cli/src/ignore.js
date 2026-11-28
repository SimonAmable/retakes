// A small .gitignore-style matcher: *, **, ?, trailing "/" for directories,
// a leading "/" (or any inner "/") anchors to the project root, "!" re-includes.
function globToRegExp(glob) {
  let s = "";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === "*") {
      if (glob[i + 1] === "*") {
        if (glob[i + 2] === "/") {
          s += "(?:.*/)?";
          i += 2;
        } else {
          s += ".*";
          i += 1;
        }
      } else s += "[^/]*";
    } else if (ch === "?") s += "[^/]";
    else s += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${s}$`, process.platform === "win32" || process.platform === "darwin" ? "i" : "");
}

export function compileIgnore(patterns) {
  const rules = [];
  for (let raw of patterns) {
    let p = String(raw).trim();
    if (!p || p.startsWith("#")) continue;
    let negate = false;
    if (p.startsWith("!")) {
      negate = true;
      p = p.slice(1);
    }
    const dirOnly = p.endsWith("/");
    if (dirOnly) p = p.slice(0, -1);
    const anchored = p.startsWith("/") || p.includes("/");
    if (p.startsWith("/")) p = p.slice(1);
    rules.push({ negate, dirOnly, anchored, re: globToRegExp(p) });
  }
  return function isIgnored(rel, isDir) {
    let ignored = false;
    const base = rel.slice(rel.lastIndexOf("/") + 1);
    for (const r of rules) {
      if (r.dirOnly && !isDir) continue;
      if (r.re.test(r.anchored ? rel : base)) ignored = !r.negate;
    }
    return ignored;
  };
}
