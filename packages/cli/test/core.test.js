import test from "node:test";
import assert from "node:assert/strict";
import { compileIgnore } from "../src/ignore.js";
import { lineDiff, hunks, countOps } from "../src/diff.js";
import { parseScenes } from "../src/adapters/hyperframes.js";
import { locateGeneric } from "../src/adapters/locate.js";
import { parseTarget, slugify } from "../src/util.js";
import { diffManifests } from "../src/snapshot.js";

test("ignore rules: dirs, anchors, globs, negation", () => {
  const ig = compileIgnore(["node_modules/", "/renders/", "*.log", "**/cache/**", "secret.txt", "!keep.log"]);
  assert.equal(ig("node_modules", true), true);
  assert.equal(ig("a/node_modules", true), true);
  assert.equal(ig("node_modules", false), false);
  assert.equal(ig("renders", true), true);
  assert.equal(ig("sub/renders", true), false);
  assert.equal(ig("x/y/debug.log", false), true);
  assert.equal(ig("keep.log", false), false);
  assert.equal(ig("a/cache/b.bin", false), true);
  assert.equal(ig("deep/secret.txt", false), true);
  assert.equal(ig("index.html", false), false);
});

test("line diff and hunks", () => {
  const a = "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten";
  const b = "one\ntwo\nTHREE\nfour\nfive\nsix\nseven\neight\nnine\nten\neleven";
  const ops = lineDiff(a, b);
  assert.deepEqual(countOps(ops), { add: 2, del: 1 });
  const h = hunks(ops, 1);
  assert.equal(h.filter((l) => l.startsWith("@@")).length, 2);
  assert.ok(h.includes("-three") && h.includes("+THREE") && h.includes("+eleven"));
  assert.deepEqual(countOps(lineDiff("same", "same")), { add: 0, del: 0 });
});

test("HyperFrames scene map and timestamp lookup", () => {
  const html = `<div id="root" data-composition-id="main" data-start="0" data-duration="10">
    <div id="s02" data-composition-id="s02-built" data-composition-src="compositions/s02.html" data-start="2.5" data-duration="3"></div>
    <div id="s01" data-composition-id="s01-intro" data-composition-src="compositions/s01.html" data-start="0" data-duration="2.5"></div>
  </div>`;
  const scenes = parseScenes(html);
  assert.deepEqual(scenes.map((s) => s.id), ["s01-intro", "s02-built"]);
  assert.deepEqual(locateGeneric(scenes, 3.25), { scene: "s02-built", file: "compositions/s02.html", local: 0.75 });
  assert.equal(locateGeneric(scenes, 9), null);
});

test("targets and slugs", () => {
  assert.deepEqual(parseTarget("ana/launch@3"), { host: null, handle: "ana", slug: "launch", number: 3 });
  assert.deepEqual(parseTarget("https://retakes.video/ana/launch/v/2"), { host: "https://retakes.video", handle: "ana", slug: "launch", number: 2 });
  assert.throws(() => parseTarget("nope"));
  assert.equal(slugify("My Launch Ad!"), "my-launch-ad");
});

test("manifest diff", () => {
  const d = diffManifests({ a: { h: "1", s: 1 }, b: { h: "2", s: 1 } }, { a: { h: "1", s: 1 }, b: { h: "3", s: 1 }, c: { h: "4", s: 1 } });
  assert.deepEqual([d.added, d.changed, d.removed, d.total], [["c"], ["b"], [], 2]);
});

test("new projects are private unless --public", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { init } = await import("../src/commands/local.js");
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "retakes-vis-"));
  const log = console.log;
  console.log = () => {};
  try {
    const a = await init({ positionals: [path.join(base, "a")], values: {} });
    const b = await init({ positionals: [path.join(base, "b")], values: { public: true } });
    assert.equal(a.config.visibility, "private");
    assert.equal(b.config.visibility, "public");
  } finally {
    console.log = log;
    fs.rmSync(base, { recursive: true, force: true });
  }
});
