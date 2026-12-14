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
  const found = code("const v = figma.variables.getLocalVariables();", { dynamicPage: false });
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

test("under dynamic-page, a deprecated call that will throw gets its own finding", () => {
  const found = code("const v = figma.variables.getVariableById(id);");
  assert.deepEqual(found.map((f) => [f.id, f.rule, f.source, f.api]), [
    ["index-throws-under-dynamic-page", "throws-under-dynamic-page", "typings", "VariablesAPI.getVariableById"],
  ]);
  assert.equal(
    found[0]!.message,
    "`figma.variables.getVariableById` throws when the plugin manifest has \"documentAccess\": \"dynamic-page\" " +
      "(deprecated in @figma/plugin-typings 1.143.0); use `VariablesAPI.getVariableByIdAsync` instead.",
  );
});

test("without dynamic-page, the same call is only deprecated", () => {
  assert.deepEqual(pairs("figma.variables.getVariableById(id);", { dynamicPage: false }), [[1, "index-deprecated-member"]]);
});

test("a deprecated call that doesn't throw stays deprecated-api under dynamic-page", () => {
  assert.deepEqual(pairs("const grid = figma.getSlideGrid();"), [[1, "index-deprecated-member"]]);
});

test("a throwing method is found through any receiver", () => {
  const found = code("text.setRangeTextStyleId(0, 4, id);");
  assert.deepEqual(found.map((f) => [f.id, f.api]), [["index-throws-under-dynamic-page", "BaseNonResizableTextMixin.setRangeTextStyleId"]]);
  assert.match(found[0]!.message, /^`BaseNonResizableTextMixin\.setRangeTextStyleId` throws when /);
});

test("a folder's manifest decides: dynamic-page throws, without it only deprecated", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-check-"));
  writeFileSync(join(dir, "code.js"), "figma.variables.getVariableById(id);\n");
  const ids = () => check({ kind: "paths", paths: [dir] }).findings.map((f) => f.id);
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ main: "code.js", documentAccess: "dynamic-page" }));
  assert.deepEqual(ids(), ["index-throws-under-dynamic-page"]);
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ main: "code.js" }));
  assert.deepEqual(ids(), ["index-deprecated-member"]);
});

function plugin(files: Record<string, string>, manifest: object = { main: "code.js", documentAccess: "dynamic-page" }): string {
  const dir = mkdtempSync(join(tmpdir(), "atlas-check-"));
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}
const folderFindings = (dir: string) => check({ kind: "paths", paths: [dir] }).findings.map((f) => [f.path, f.line, f.id]);
const FIND_ALL = 'const texts = figma.root.findAll((n) => n.type === "TEXT");\n';

test("in a dynamic-page plugin, figma.root.findAll needs loadAllPagesAsync somewhere in the worker code", () => {
  const dir = plugin({ "code.js": "\n" + FIND_ALL });
  const { findings } = check({ kind: "paths", paths: [dir] });
  assert.deepEqual(findings.map((f) => [f.path, f.line, f.id, f.rule, f.api]), [
    ["code.js", 2, "index-needs-load-all-pages", "needs-load-all-pages", "DocumentNode.findAll"],
  ]);
  assert.equal(
    findings[0]!.message,
    "`figma.root.findAll` needs `await figma.loadAllPagesAsync()` first when the manifest has \"documentAccess\": \"dynamic-page\" " +
      "(@figma/plugin-typings 1.143.0), and no worker file here calls it.",
  );
});

test("a loadAllPagesAsync call in any worker file is enough, but not one in the UI or a comment", () => {
  assert.deepEqual(folderFindings(plugin({ "code.js": FIND_ALL, "boot.js": "await figma.loadAllPagesAsync();\n" })), []);
  assert.deepEqual(folderFindings(plugin({ "code.js": "// figma.loadAllPagesAsync()\n" + FIND_ALL })), [["code.js", 2, "index-needs-load-all-pages"]]);
  assert.deepEqual(
    folderFindings(plugin({ "code.js": FIND_ALL, "ui.html": "<script>window.x = 1; figma.loadAllPagesAsync();</script>" })),
    [["code.js", 1, "index-needs-load-all-pages"]],
  );
});

test("without dynamic-page, findAll needs nothing", () => {
  assert.deepEqual(folderFindings(plugin({ "code.js": FIND_ALL }, { main: "code.js" })), []);
});

test("findAll on a page or a frame isn't DocumentNode's, so it needs nothing", () => {
  assert.deepEqual(folderFindings(plugin({ "code.js": "figma.currentPage.findAll();\nframe.findAll();\n" })), []);
});

test("a script on stdin gets needs-load-all-pages unless it calls loadAllPagesAsync itself (#9)", () => {
  const [f] = code(FIND_ALL);
  assert.deepEqual([f?.line, f?.id, f?.api], [1, "index-needs-load-all-pages", "DocumentNode.findAll"]);
  assert.ok(f!.message.endsWith("and the script doesn't call it."), f!.message);
  assert.deepEqual(pairs("await figma.loadAllPagesAsync();\n" + FIND_ALL), []);
  assert.deepEqual(pairs("// await figma.loadAllPagesAsync();\n" + FIND_ALL), [[2, "index-needs-load-all-pages"]]);
  assert.deepEqual(pairs(FIND_ALL, { dynamicPage: false }), []);
});

test("on stdin, one loadAllPagesAsync call clears all three unloaded-page findings (#9)", () => {
  const script = [
    "figma.on('documentchange', () => {});",
    "for (const page of figma.root.children) console.log(page.children.length);",
    FIND_ALL,
  ].join("\n");
  assert.deepEqual(pairs(script), [
    [1, "documentchange-without-loadall"],
    [2, "unloaded-page-walk-for-of"],
    [3, "index-needs-load-all-pages"],
  ]);
  assert.deepEqual(pairs("await figma.loadAllPagesAsync();\n" + script), []);
});

test("a style id copied into a plain object isn't a style-ID write, but one on a node is (#8)", () => {
  const script = [
    "const out = {};",
    "const node = await figma.getNodeByIdAsync('1:2');",
    'if (node && node.type === "TEXT") {',
    "  out.textStyleId = node.textStyleId;",
    "  out.fillStyleId = node.fillStyleId;",
    "}",
    "node.textStyleId = 'S:1';",
    "return out;",
  ].join("\n");
  assert.deepEqual(pairs(script), [[7, "sync-style-id-assign"]]);
});

test("a deprecated method is found through any receiver", () => {
  const found = code("const all = await vars.getLocalVariableCollections();", { dynamicPage: false });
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
  assert.deepEqual(pairs("figma.variables?.getLocalVariables();"), [[1, "index-throws-under-dynamic-page"]]);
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
