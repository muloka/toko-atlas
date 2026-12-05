import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../src/check.ts";

const code = (c: string, opts?: { dynamicPage?: boolean }) => check({ kind: "code", code: c }, opts).findings;
const pairs = (c: string, opts?: { dynamicPage?: boolean }) => code(c, opts).map((f) => [f.line, f.id]);

const SAMPLE = [
  'const node = figma.getNodeById("1:2");',
  "const main = node.mainComponent;",
  "await figma.loadFontAsync(node.fontName);",
  "node.fills[0].color = { r: 1, g: 0, b: 0 };",
  "node.setBoundVariable('fills', variable);",
  'const v = await figma.variables.getVariableByName("brand/primary");',
].join("\n");

test("the vision doc's 6-line sample gives one finding per line", () => {
  assert.deepEqual(pairs(SAMPLE), [
    [1, "sync-get-node-by-id"],
    [2, "sync-main-component-read"],
    [3, "mixed-font-load-direct"],
    [4, "frozen-paint-index-assign"],
    [5, "paint-bound-variable"],
    [6, "index-unknown-member"],
  ]);
  const unknown = code(SAMPLE).at(-1)!;
  assert.equal(
    unknown.message,
    "`figma.variables.getVariableByName` isn't in @figma/plugin-typings 1.143.0: VariablesAPI has no member `getVariableByName`.",
  );
  assert.deepEqual([unknown.rule, unknown.source, unknown.api, unknown.path], ["unknown-api", "typings", "VariablesAPI.getVariableByName", "<code>"]);
});

test("a deprecated member names its replacement", () => {
  const found = code("const v = figma.variables.getLocalVariables();");
  assert.deepEqual(found.map((f) => [f.id, f.rule, f.api]), [["index-deprecated-member", "deprecated-api", "VariablesAPI.getLocalVariables"]]);
  assert.equal(
    found[0]!.message,
    "`figma.variables.getLocalVariables` is deprecated in @figma/plugin-typings 1.143.0; use `VariablesAPI.getLocalVariablesAsync` instead.",
  );
});

test("a field-notes finding about the same API on the same line replaces the typings one", () => {
  assert.deepEqual(pairs("figma.getNodeById(id);"), [[1, "sync-get-node-by-id"]]);
  assert.deepEqual(pairs("figma.getNodeById(id);", { dynamicPage: false }), [[1, "index-deprecated-member"]]);
});

test("a deprecated method is found through any receiver", () => {
  const found = code("const all = await vars.getLocalVariableCollections();");
  assert.deepEqual(found.map((f) => [f.id, f.api]), [["index-deprecated-member", "VariablesAPI.getLocalVariableCollections"]]);
  assert.match(found[0]!.message, /use `VariablesAPI\.getLocalVariableCollectionsAsync` instead\.$/);
});

test("a deprecation without a {@link} has no 'use … instead'", () => {
  const [f] = code("figma.currentPage.selection[0].resetOverrides();\nconst x = figma.root.children;");
  assert.equal(f!.id, "index-deprecated-member");
  assert.ok(!f!.message.includes("instead"), f!.message);
  assert.ok(f!.message.endsWith("is deprecated in @figma/plugin-typings 1.143.0."), f!.message);
});

test("a chain split across lines reports the missing member's line", () => {
  assert.deepEqual(pairs("const v = figma\n  .variables\n  .getVariableByName('x');"), [[3, "index-unknown-member"]]);
});

test("Review Focus 5: chains Atlas can't fully resolve give no unknown-API finding", () => {
  assert.deepEqual(pairs("figma['getNodeById'](id);"), []);
  assert.deepEqual(pairs("figma.variables?.getLocalVariables();"), [[1, "index-deprecated-member"]]);
  assert.deepEqual(pairs("const v = await figma\n  .variables\n  .getLocalVariablesAsync();"), []);
  assert.deepEqual(pairs("const f = figma.currentPage.selection[0].fills;"), []);
});

test("typings checks skip strings, comments and ui code", () => {
  assert.deepEqual(pairs("// figma.variables.getVariableByName\nconst s = 'figma.nope';"), []);
  const dir = mkdtempSync(join(tmpdir(), "atlas-check-"));
  writeFileSync(join(dir, "ui.html"), "<script>const x = figma.nope;</script>");
  assert.deepEqual(check({ kind: "paths", paths: [dir] }).findings, []);
});

test("a folder gets typings findings too, with file paths", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-check-"));
  writeFileSync(join(dir, "code.js"), "\nconst v = figma.variables.getVariableByName('x');\n");
  const { findings } = check({ kind: "paths", paths: [dir] });
  assert.deepEqual(findings.map((f) => [f.path, f.line, f.id]), [["code.js", 2, "index-unknown-member"]]);
});
