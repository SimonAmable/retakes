import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BRAND } from "../brand.js";
import { c } from "../util.js";

const SKILLS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "skills");
const SKILL_SRC = path.join(SKILLS_DIR, BRAND.skillName);
const allSkills = () => fs.readdirSync(SKILLS_DIR, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

export const AGENTS_SNIPPET = `## Video versions (${BRAND.name})
This project is versioned with \`${BRAND.bin}\`. After every render:
\`${BRAND.bin} save -m "<what changed>" --prompt "<what the user asked for>"\`, then \`${BRAND.bin} push\` (private by default; add \`--public\` only when the user asks to share it).
Before changing anything after a review, run \`${BRAND.bin} feedback\`: it lists open frame comments with the
scene file and local time each one points at, plus a marked still per comment. Fix them, render, then
\`${BRAND.bin} save -m "..." --resolves <ids>\` and \`${BRAND.bin} push\`. Never edit ${BRAND.dir}/ by hand.
You can't play video: to understand one (a reference or your render), run \`${BRAND.bin} watch <video>\` and read its
WATCH.md, timeline.png and overview.jpg first. After a change, \`${BRAND.bin} vdiff\` shows only the shots that changed;
\`${BRAND.bin} match <reference>\` scores your render against a reference shot by shot.
`;

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

export async function skill(args) {
  const sub = args.positionals[0] || "install";
  if (sub === "print") return console.log(fs.readFileSync(path.join(args.positionals[1] ? path.join(SKILLS_DIR, args.positionals[1]) : SKILL_SRC, "SKILL.md"), "utf8"));
  if (sub === "list") return console.log(allSkills().join("\n"));
  if (sub === "agents-md") return console.log(AGENTS_SNIPPET);
  if (sub !== "install") return console.log(`Usage: ${BRAND.bin} skill install [--claude] [--codex] [--dir <path>] | print | agents-md`);
  const home = os.homedir();
  const roots = [];
  if (args.values.dir) roots.push(path.resolve(args.values.dir));
  const pickClaude = args.values.claude || (!args.values.codex && !args.values.dir);
  const pickCodex = args.values.codex || (!args.values.claude && !args.values.dir);
  if (pickClaude) roots.push(path.join(home, ".claude", "skills"));
  if (pickCodex) roots.push(path.join(process.env.CODEX_HOME || path.join(home, ".codex"), "skills"));
  const names = allSkills();
  for (const root of roots) {
    for (const name of names) copyDir(path.join(SKILLS_DIR, name), path.join(root, name));
    console.log(`${c.green("✓")} ${names.join(", ")} → ${root}`);
  }
  console.log(c.dim(`\nFor repos that use AGENTS.md, add this block (\`${BRAND.bin} skill agents-md\` prints it):\n`));
  console.log(AGENTS_SNIPPET);
}
