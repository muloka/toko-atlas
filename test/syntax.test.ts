import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../src/check.ts";

const found = (code: string) => check({ kind: "code", code }).findings.filter((f) => f.rule === "syntax-error");

test("a script that doesn't parse gets a syntax-error finding on its line", () => {
  const [f, ...rest] = found("a();\nb(;\n");
  assert.equal(rest.length, 0);
  assert.deepEqual([f!.id, f!.rule, f!.source, f!.path, f!.line], ["syntax-error", "syntax-error", "syntax", "<code>", 2]);
  assert.equal(f!.message, "The script doesn't parse as JavaScript (Unexpected token ';'), so figma_execute would fail before running any of it.");
});

test("top-level return and await parse, since figma_execute runs a script inside an async function", () => {
  assert.deepEqual(found("const n = await f();\nreturn n;"), []);
  assert.deepEqual(found("// only a comment"), []);
});

test("a script that ends with something open points at its last line", () => {
  // Node can tell from the script itself here, and says what's missing.
  const [call] = found("foo(\n  1,\n  2");
  assert.deepEqual([call!.line, call!.message.includes("(missing ) after argument list)")], [3, true]);
  // Here Node only notices at the wrapper's closing brace, past the script's end.
  const [block] = found("if (x) {\n  y();");
  assert.equal(block!.line, 2);
  assert.match(block!.message, /\(it ends before every bracket, string or comment is closed\)/);
});

test("TypeScript syntax in a script is a syntax error: figma_execute runs JavaScript", () => {
  assert.equal(found("const x: number = 1;").length, 1);
});

test("checking a script never runs it", () => {
  const file = join(mkdtempSync(join(tmpdir(), "atlas-syntax-")), "ran");
  check({ kind: "code", code: `require("node:fs").writeFileSync(${JSON.stringify(file)}, "x");` });
  check({ kind: "code", code: `})(); require("node:fs").writeFileSync(${JSON.stringify(file)}, "x"); (function() {` });
  assert.equal(existsSync(file), false);
});

test("files in a folder aren't compiled: they may be modules, TypeScript or bundles", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-syntax-"));
  writeFileSync(join(dir, "code.ts"), "const x: number = 1;\nexport {};\n");
  assert.deepEqual(check({ kind: "paths", paths: [dir] }).findings, []);
});
