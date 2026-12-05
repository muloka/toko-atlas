import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collect, detectRole, extractScripts } from "../src/files.ts";
import { lint } from "../src/lint.ts";
import { dataPath } from "../src/paths.ts";
import { loadRules } from "../src/rules/load.ts";

const rules = loadRules(JSON.parse(readFileSync(dataPath("lint-rules.json"), "utf8")));

/** A fresh folder (real path) holding the given files. */
function project(files: Record<string, string | Uint8Array>): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "atlas-files-")));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}
const lintDir = (dir: string) => lint({ kind: "paths", paths: [dir], cwd: dir }, rules);
const lines = (findings: { line: number; id: string; path: string }[]) => findings.map((f) => [f.path, f.line, f.id]);

// Roles

test("detectRole: figma. only is worker, DOM only is ui, neither is both", () => {
  assert.equal(detectRole("figma.x()"), "worker");
  assert.equal(detectRole("window.focus()"), "ui");
  assert.equal(detectRole("foo()"), "both");
  assert.equal(detectRole("figma.x(); document.title = 'a';"), "both");
});

test("detectRole: markers are whole words, and a dot before one is fine", () => {
  assert.equal(detectRole("globalThis.window.x"), "ui");
  assert.equal(detectRole("subwindow.focus(); figma.x()"), "worker");
  assert.equal(detectRole("$document.title = 'a'; figma.x()"), "worker");
});

// Pages

test("extractScripts: skips src scripts and scripts inside HTML comments", () => {
  const html = [
    '<script src="a.js"></script>',
    "<!-- <script>figma.getNodeById(1)</script> -->",
    "<script>one()</script>",
  ].join("\n");
  assert.deepEqual(extractScripts(html), [{ firstLine: 3, text: "one()" }]);
});

test("extractScripts: a script starts on the line where its opening tag ends", () => {
  const html = '<p>hi</p>\n<script\n  type="module" data-x="a>b">\nfigma.x();\n</SCRIPT>';
  assert.deepEqual(extractScripts(html), [{ firstLine: 3, text: "\nfigma.x();\n" }]);
});

test("extractScripts: a <script> inside <style> isn't a script", () => {
  assert.deepEqual(extractScripts("<style>/* <script>x()</script> */</style><script>y()</script>"), [
    { firstLine: 1, text: "y()" },
  ]);
});

// Walking

test("a symlink loop terminates, and a symlinked file is linted once under its real path", () => {
  const dir = project({ "real.js": "figma.getNodeById('1:2');\n", "a/keep.txt": "" });
  symlinkSync("..", join(dir, "a", "link"));
  symlinkSync("real.js", join(dir, "alias.js"));
  assert.deepEqual(lines(lintDir(dir).findings), [["real.js", 1, "sync-get-node-by-id"]]);
});

test("a symlink to a file outside the folder is reported by its absolute path", () => {
  const outside = project({ "x.js": "figma.getNodeById('1:2');\n" });
  const dir = project({});
  symlinkSync(join(outside, "x.js"), join(dir, "x.js"));
  assert.deepEqual(lines(lintDir(dir).findings), [[join(outside, "x.js"), 1, "sync-get-node-by-id"]]);
});

test("CRLF files report the same lines as LF files", () => {
  const dir = project({ "code.js": "figma.getNodeById(id);\r\nconst n = figma.currentPage;\r\nfigma.currentPage = n;\r\n" });
  assert.deepEqual(lines(lintDir(dir).findings), [
    ["code.js", 1, "sync-get-node-by-id"],
    ["code.js", 3, "sync-current-page-assign"],
  ]);
});

test("invalid UTF-8 is decoded with replacement characters and linted", () => {
  const bytes = new Uint8Array([0xff, 0xfe, ...new TextEncoder().encode("figma.getNodeById(1)")]);
  const dir = project({ "code.js": bytes });
  assert.deepEqual(lines(lintDir(dir).findings), [["code.js", 1, "sync-get-node-by-id"]]);
});

test("an unreadable file is skipped with its reason", { skip: process.getuid?.() === 0 && "running as root" }, () => {
  const dir = project({ "code.js": "figma.getNodeById(1)", "ok.js": "figma.getStyleById(1)" });
  chmodSync(join(dir, "code.js"), 0o000);
  try {
    const { findings, skipped } = lintDir(dir);
    assert.deepEqual(lines(findings), [["ok.js", 1, "sync-get-style-by-id"]]);
    assert.equal(skipped.length, 1);
    assert.equal(skipped[0]!.path, "code.js");
    assert.match(skipped[0]!.reason, /EACCES/);
  } finally {
    chmodSync(join(dir, "code.js"), 0o644);
  }
});

// Code strings

test("a code string is one chunk at <code>, with its role from its content", () => {
  const { chunks, projectFiles, dynamicPage } = collect({ kind: "code", code: "figma.getNodeById('1:2');" });
  assert.deepEqual(chunks, [{ path: "<code>", role: "worker", firstLine: 1, text: "figma.getNodeById('1:2');" }]);
  assert.deepEqual(projectFiles, [{ role: "worker", text: "figma.getNodeById('1:2');" }]);
  assert.equal(dynamicPage, true);
});

test("the import scanner doesn't run on a code string", () => {
  const code = "const m = await import('./x.js');\n";
  assert.deepEqual(lines(lintDir(project({ "code.js": code })).findings), [["code.js", 1, "import-loader-scanner"]]);
  assert.deepEqual(lint({ kind: "code", code }, rules).findings, []);
});

test("a named file that isn't JS/TS or HTML is skipped, not ignored", () => {
  const dir = project({ "script.txt": "figma.getNodeById(1)", "code.js": "figma.getStyleById(1)" });
  const { chunks, skipped, checked } = collect({ kind: "paths", paths: ["script.txt", "code.js"], cwd: dir });
  assert.deepEqual(chunks.map((c) => c.path), ["code.js"]);
  assert.deepEqual(skipped, [{ path: "script.txt", reason: "not a JS/TS or HTML file" }]);
  assert.equal(checked, 1);
});

test("a named path that isn't a file or folder is skipped with that reason", () => {
  const dir = project({});
  execFileSync("mkfifo", [join(dir, "pipe.js")]);
  const { skipped, checked } = collect({ kind: "paths", paths: ["pipe.js"], cwd: dir });
  assert.deepEqual(skipped, [{ path: "pipe.js", reason: "not a file or folder" }]);
  assert.equal(checked, 0);
});

test("checked counts the files read, and a code string counts as one", () => {
  assert.equal(collect({ kind: "paths", paths: [project({ "a.js": "", "b.html": "<p>", "c.md": "" })] }).checked, 2);
  assert.equal(collect({ kind: "code", code: "" }).checked, 1);
});
