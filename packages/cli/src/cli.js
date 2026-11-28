import { parseArgs } from "node:util";
import { BRAND } from "./brand.js";
import { CliError, c } from "./util.js";
import * as local from "./commands/local.js";
import * as remote from "./commands/remote.js";
import { skill } from "./commands/skill.js";
import * as video from "./commands/video.js";

const S = { type: "string" };
const B = { type: "boolean" };
const remoteOpt = { remote: S };

const COMMANDS = {
  init: { run: local.init, opts: { engine: S, title: S, slug: S, public: B, private: B, ...remoteOpt }, usage: "init [dir] [--engine hyperframes|remotion|generic] [--title t] [--public]", about: "Start versioning this folder" },
  save: { run: local.save, opts: { message: { type: "string", short: "m" }, prompt: { type: "string", short: "p" }, "prompt-file": S, render: S, "no-render": B, agent: S, resolves: S, star: B, amend: B }, usage: 'save -m "msg" [--prompt "ask"] [--render file] [--resolves c_1,c_2] [--amend]', about: "Snapshot source + newest render as a version" },
  log: { run: local.log, opts: { json: B }, usage: "log [--json]", about: "List versions" },
  status: { run: local.status, opts: {}, usage: "status", about: "What changed since HEAD" },
  diff: { run: local.diff, opts: { patch: B }, usage: "diff [a] [b] [--patch]", about: "Compare two versions (or HEAD with your files)" },
  checkout: { run: local.checkout, opts: { force: B, render: B }, usage: "checkout <n> [--force] [--render]", about: "Restore a version's source" },
  engines: { run: local.engines, opts: {}, usage: "engines", about: "List supported engines" },
  login: { run: remote.login, opts: { token: S, "no-browser": B, ...remoteOpt }, usage: "login [--remote url] [--token t]", about: "Connect this machine to a server" },
  logout: { run: remote.logout, opts: remoteOpt, usage: "logout", about: "Forget the saved token" },
  whoami: { run: remote.whoami, opts: remoteOpt, usage: "whoami", about: "Show account, plan and storage" },
  push: { run: remote.push, opts: { public: B, private: B, link: B, ...remoteOpt }, usage: "push [--public|--private] [--link]", about: "Upload new versions. Private by default; --public shares it (--link: reattach to your project with this slug)" },
  feedback: { run: remote.feedback, opts: { json: B, all: B, "no-frames": B, ...remoteOpt }, usage: "feedback [--json] [--all] [--no-frames]", about: "Pull frame comments for your agent" },
  resolve: { run: remote.resolve, opts: { reopen: B, ...remoteOpt }, usage: "resolve <c_id,...> [--reopen]", about: "Mark comments done" },
  fork: { run: remote.fork, opts: { "with-render": B, ...remoteOpt }, usage: "fork <handle/slug[@n]> [dir] [--with-render]", about: "Copy a project to build on" },
  remix: { run: remote.remix, opts: { engine: S, title: S, ...remoteOpt }, usage: "remix <handle/slug[@n]> [dir]", about: "Start your own video in another one's style" },
  open: { run: remote.open, opts: {}, usage: "open [n]", about: "Open the project page" },
  watch: { run: video.watch, opts: { out: S, force: B, bursts: S, json: B, ...remoteOpt }, usage: "watch <video|v3|handle/slug[@n]|url> [--out dir] [--force]", about: "Turn a video into sheets, shots, bursts, beats and a cue sheet an agent can read" },
  match: { run: video.match, opts: { out: S, threshold: S, all: B, json: B, ...remoteOpt }, usage: "match <reference> [yours] [--threshold 0.75] [--all]", about: "Score your render against a reference, shot by shot (images only for what fails or changed)" },
  vdiff: { run: video.vdiff, opts: {}, usage: "vdiff [a] [b]", about: "What visibly changed between two takes (default: last render vs the one before)" },
  skill: { run: skill, opts: { claude: B, codex: B, dir: S }, usage: "skill install [--claude] [--codex] | print | agents-md", about: "Teach Claude Code / Codex to use this" },
};
COMMANDS["pull-feedback"] = COMMANDS.feedback;

function help() {
  console.log(`${c.bold(BRAND.name)} — version control for agent-made video\n`);
  console.log(`Usage: ${BRAND.bin} <command>\n`);
  for (const [name, cmd] of Object.entries(COMMANDS)) {
    if (name === "pull-feedback") continue;
    console.log(`  ${c.cyan(cmd.usage)}\n      ${c.dim(cmd.about)}`);
  }
  console.log(`\nEnvironment: ${BRAND.remoteEnv} (server URL), ${BRAND.tokenEnv} (token for CI/agents).`);
}

export async function main(argv) {
  const [name, ...rest] = argv;
  if (!name || name === "help" || name === "--help" || name === "-h") return help();
  if (name === "--version" || name === "-v") return console.log("0.1.0");
  const cmd = COMMANDS[name];
  if (!cmd) {
    console.error(`Unknown command "${name}". Run \`${BRAND.bin} help\`.`);
    process.exitCode = 1;
    return;
  }
  try {
    const args = parseArgs({ args: rest, options: { help: { type: "boolean", short: "h" }, ...cmd.opts }, allowPositionals: true, strict: true });
    if (args.values.help) return console.log(`${BRAND.bin} ${cmd.usage}\n  ${cmd.about}`);
    await cmd.run(args);
  } catch (e) {
    if (e instanceof CliError || e?.code?.startsWith?.("ERR_PARSE_ARGS")) {
      console.error(`${c.red("✗")} ${e.message}`);
      process.exitCode = 1;
    } else {
      console.error(e);
      process.exitCode = 1;
    }
  }
}
