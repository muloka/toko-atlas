import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { API_MAP } from "../src/api-map.ts";
import { loadIndex } from "../src/index/load.ts";
import { dataPath } from "../src/paths.ts";

const ruleIds = new Set<string>(JSON.parse(readFileSync(dataPath("lint-rules.json"), "utf8")).rules.map((r: { id: string }) => r.id));
const decls = loadIndex().decls;

test("every API_MAP key is a field-notes rule id", () => {
  for (const id of Object.keys(API_MAP)) assert.ok(ruleIds.has(id), id);
});

test("every API_MAP api and replacement is in the typings index", () => {
  for (const [id, entries] of Object.entries(API_MAP)) {
    assert.ok(entries.length > 0, id);
    for (const { api, replacement } of entries) {
      assert.ok(Object.hasOwn(decls, api), `${id}: ${api}`);
      if (replacement !== undefined) assert.ok(Object.hasOwn(decls, replacement), `${id}: ${replacement}`);
    }
  }
});
