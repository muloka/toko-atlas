import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packageRoot } from "../src/paths.ts";

const CLI = join(packageRoot(), "dist", "src", "cli.js");
const run = (args: string[], input?: string) =>
  spawnSync(process.execPath, [CLI, ...args], { cwd: packageRoot(), input, encoding: "utf8" });

test("check <folder> --json gives the case's findings and exits 1", () => {
  const r = run(["check", "spec/fixtures/role-detection", "--json"]);
  assert.equal(r.status, 1, r.stderr);
  const expected = JSON.parse(readFileSync(join(packageRoot(), "spec/fixtures/role-detection/expected.json"), "utf8"));
  const out = JSON.parse(r.stdout);
  assert.equal(out.findings.length, 8);
  assert.deepEqual(
    out.findings.map(({ id, rule, path, line }: Record<string, unknown>) => ({ id, rule, path, line })),
    expected.findings,
  );
  assert.deepEqual(out.skipped, []);
});

test("check on a clean folder exits 0 and prints nothing", () => {
  const r = run(["check", "vendor/field-notes/rules/fixtures/clean-plugin"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "");
});

test("without dynamic-page, a deprecated call is still a typings finding", () => {
  const r = run(["check", "spec/fixtures/manifest-unreadable"]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(
    r.stdout,
    "code.js:1: [deprecated-api] `figma.getNodeById` is deprecated in @figma/plugin-typings 1.143.0; use `PluginAPI.getNodeByIdAsync` instead.\n",
  );
});

test("check - reads a code string from stdin", () => {
  const r = run(["check", "-"], "figma.getNodeById(id)");
  assert.equal(r.status, 1, r.stderr);
  const [first] = r.stdout.split("\n");
  assert.ok(first!.startsWith("<code>:1: [dynamic-page-sync-api]"), first);
  assert.ok(
    first!.endsWith(
      "(see https://github.com/muloka/figma-plugin-field-notes/blob/v5.1.1/notes/dynamic-page-and-events.md#sync-lookup-page-and-style-apis-throw-under-documentaccess-dynamic-page)",
    ),
    first,
  );
});

test("a typings finding has no link", () => {
  const r = run(["check"], "const v = figma.variables.getVariableByName('x');");
  assert.equal(r.status, 1, r.stderr);
  assert.equal(
    r.stdout,
    "<code>:1: [unknown-api] `figma.variables.getVariableByName` isn't in @figma/plugin-typings 1.143.0: VariablesAPI has no member `getVariableByName`.\n",
  );
});

test("check on a path that doesn't exist exits 2", () => {
  const r = run(["check", "does/not/exist"]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /does\/not\/exist/);
});

test("lookup exits 1 when a name is missing", () => {
  const r = run(["lookup", "figma.variables.getVariableByName"]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /VariablesAPI has no member `getVariableByName`/);
  assert.equal(run(["lookup", "figma.variables.setBoundVariableForPaint"]).status, 0);
});

test("search joins its words into one question", () => {
  const r = run(["search", "load", "a", "font"]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.split("\n")[0]!.startsWith("PluginAPI.loadFontAsync"), r.stdout);
});

test("usage errors exit 2", () => {
  assert.equal(run([]).status, 2);
  assert.equal(run(["frobnicate"]).status, 2);
  assert.equal(run(["lookup"]).status, 2);
  assert.equal(run(["search"]).status, 2);
  assert.equal(run(["check", "--nope"]).status, 2);
  assert.equal(run(["--help"]).status, 0);
});

test("check exits 2 when a named file couldn't be checked, after printing what it found", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-cli-"));
  writeFileSync(join(dir, "script.txt"), "figma.getNodeById(1)");
  writeFileSync(join(dir, "code.js"), "figma.getStyleById(1)");
  const r = spawnSync(process.execPath, [CLI, "check", "script.txt", "code.js"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /^code\.js:1: \[dynamic-page-sync-api\]/);
  assert.match(r.stderr, /skipped: script\.txt \(not a JS\/TS or HTML file\)/);
});

test("check exits 2 when there was nothing to check", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-cli-"));
  writeFileSync(join(dir, "README.md"), "# hi");
  const r = run(["check", dir]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no JS\/TS or HTML files/);
});

test("--manifest with a script on stdin is a usage error", () => {
  const r = run(["check", "--manifest", "spec/fixtures/manifest-unreadable/manifest.json"], "figma.getNodeById(1)");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--manifest/);
});
