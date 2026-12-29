import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packageRoot } from "../src/paths.ts";
import { checkTool, lookupTool, searchTool } from "../src/tools.ts";

// env {} keeps these calls out of any usage log you've turned on.
const noLog = {};
const tempDir = () => mkdtempSync(join(tmpdir(), "atlas-tools-"));
const lastLine = (text: string) => text.split("\n").at(-1);

test("lookup returns found and missing names together, without isError", () => {
  const r = lookupTool({ names: ["figma.loadFontAsync", "figma.variables.getVariableByName"] }, noLog);
  assert.equal(r.isError, undefined);
  assert.ok(r.text.startsWith("PluginAPI.loadFontAsync"), r.text);
  assert.ok(r.text.includes("VariablesAPI has no member `getVariableByName`"), r.text);
});

test("search answers, and an empty question is an error", () => {
  const r = searchTool({ question: "load a font" }, noLog);
  assert.equal(r.isError, undefined);
  assert.ok(r.text.startsWith("PluginAPI.loadFontAsync"), r.text);
  assert.equal(searchTool({ question: "   " }, noLog).isError, true);
});

test("check code: findings, and no closing line", () => {
  const r = checkTool({ code: "figma.getNodeById(id)" }, noLog);
  assert.equal(r.isError, undefined);
  assert.ok(r.text.startsWith("<code>:1: [dynamic-page-sync-api]"), r.text);
  assert.doesNotMatch(r.text, /^(No findings|The check is incomplete)/m);
});

test("check code: a clean script says so", () => {
  assert.deepEqual(checkTool({ code: "const x = 1;" }, noLog), { text: "No findings in the script." });
});

test("check path: a clean folder says how many files", () => {
  const folder = join(packageRoot(), "vendor/field-notes/rules/fixtures/clean-plugin");
  assert.deepEqual(checkTool({ path: folder }, noLog), { text: "No findings in 2 files." });
});

test("check path: findings and a skipped file end with the incomplete line", () => {
  const dir = tempDir();
  writeFileSync(join(dir, "script.txt"), "figma.getNodeById('1:2')");
  writeFileSync(join(dir, "code.js"), "figma.getStyleById('1:2')");
  const r = checkTool({ path: [join(dir, "script.txt"), join(dir, "code.js")] }, noLog);
  assert.equal(r.isError, undefined);
  assert.match(r.text, /code\.js:1: \[dynamic-page-sync-api\]/);
  assert.match(r.text, /^skipped: .*script\.txt \(not a JS\/TS or HTML file\)$/m);
  assert.equal(lastLine(r.text), "The check is incomplete: 1 file couldn't be checked (listed above).");
});

test("check path: nothing to check is incomplete, not clean", () => {
  const dir = tempDir();
  writeFileSync(join(dir, "README.md"), "# hi");
  assert.deepEqual(checkTool({ path: dir }, noLog), { text: `The check is incomplete: no JS/TS or HTML files to check in ${dir}.` });
});

test("check input errors", () => {
  const dir = tempDir();
  assert.equal(checkTool({}, noLog).isError, true);
  assert.equal(checkTool({ code: "x", path: dir }, noLog).isError, true);
  assert.equal(checkTool({ code: "x", manifest: "m.json" }, noLog).isError, true);
  assert.equal(checkTool({ path: [] }, noLog).isError, true);
  assert.equal(checkTool({ code: "" }, noLog).isError, true);
  assert.equal(checkTool({ code: "  \n" }, noLog).isError, true);
  const missing = checkTool({ path: "does/not/exist" }, noLog);
  assert.equal(missing.isError, true);
  assert.match(missing.text, /does\/not\/exist/);
  assert.match(missing.text, /absolute/);
});

test("each tool logs one line with via mcp, and input errors log nothing", () => {
  const file = join(tempDir(), "usage.jsonl");
  const env = { TOKO_ATLAS_LOG: file };
  lookupTool({ names: ["figma.loadFontAsync"] }, env);
  searchTool({ question: "load a font" }, env);
  checkTool({ code: "figma.getNodeById(id)" }, env);
  checkTool({}, env);
  const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(
    lines.map(({ command, via }) => ({ command, via })),
    [
      { command: "lookup", via: "mcp" },
      { command: "search", via: "mcp" },
      { command: "check", via: "mcp" },
    ],
  );
});

test("each tool logs the client it's given", () => {
  const file = join(tempDir(), "usage.jsonl");
  const env = { TOKO_ATLAS_LOG: file };
  const client = { name: "test", version: "0" };
  lookupTool({ names: ["figma.loadFontAsync", "figma.on"] }, env, client);
  searchTool({ question: "load a font" }, env, client);
  checkTool({ code: "figma.getNodeById(id)" }, env, client);
  const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.command), ["lookup", "lookup", "search", "check"]);
  for (const l of lines) assert.deepEqual(l.client, client, l.command);
});
