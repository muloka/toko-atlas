import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { scanText } from "../src/lexer.ts";
import { packageRoot } from "../src/paths.ts";

// Produced by strip_js_comments in field-notes v5.1.1 scripts/lint_plugin.py.
interface Vector {
  name: string;
  input: string;
  noComments: string;
  codeOnly: string;
}
const vectors: Vector[] = JSON.parse(readFileSync(join(packageRoot(), "test", "data", "lexer-vectors.json"), "utf8"));

const newlines = (s: string) => s.split("\n").length - 1;

for (const v of vectors) {
  test(`lexer matches Python: ${v.name}`, () => {
    for (const scan of ["noComments", "codeOnly"] as const) {
      const out = scanText(v.input, scan);
      assert.equal(out, v[scan], scan);
      assert.equal(out.length, v.input.length, `${scan} length`);
      assert.equal(newlines(out), newlines(v.input), `${scan} newlines`);
    }
  });
}

test("raw returns the code unchanged", () => {
  assert.equal(scanText("a // b", "raw"), "a // b");
});
