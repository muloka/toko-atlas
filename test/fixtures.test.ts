import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lint } from "../src/lint.ts";
import { dataPath, packageRoot, vendorPath } from "../src/paths.ts";
import { loadRules } from "../src/rules/load.ts";

const rules = loadRules(JSON.parse(readFileSync(dataPath("lint-rules.json"), "utf8")));

interface Expected {
  options?: { dynamicPage?: boolean };
  findings: { id: string; rule: string; path: string; line: number }[];
  negativeFor?: string[];
}

const sets = [
  { name: "field-notes", dir: vendorPath("field-notes", "rules", "fixtures") },
  { name: "atlas", dir: join(packageRoot(), "spec", "fixtures") },
];

test("there are 13 field-notes cases and 4 Atlas cases", () => {
  assert.deepEqual(
    sets.map((s) => readdirSync(s.dir, { withFileTypes: true }).filter((d) => d.isDirectory()).length),
    [13, 4],
  );
});

for (const set of sets) {
  for (const entry of readdirSync(set.dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const caseDir = join(set.dir, entry.name);
    test(`fixture ${set.name}/${entry.name}`, () => {
      const expected: Expected = JSON.parse(readFileSync(join(caseDir, "expected.json"), "utf8"));
      const { findings } = lint({ kind: "paths", paths: [caseDir], cwd: caseDir }, rules, {
        dynamicPage: expected.options?.dynamicPage,
      });
      assert.deepEqual(
        findings.map(({ id, rule, path, line }) => ({ id, rule, path, line })),
        expected.findings,
      );
      const negative = new Set(expected.negativeFor ?? []);
      assert.deepEqual(findings.filter((f) => negative.has(f.id)), []);
    });
  }
}
