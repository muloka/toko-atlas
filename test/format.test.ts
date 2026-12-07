import { test } from "node:test";
import assert from "node:assert/strict";
import { formatSearch, formatSkipped } from "../src/format.ts";
import { loadIndex } from "../src/index/load.ts";
import { notesFor } from "../src/notes.ts";
import { describeHits } from "../src/search.ts";

test("formatSkipped says which file and why", () => {
  assert.equal(formatSkipped({ path: "a.txt", reason: "not a JS/TS or HTML file" }), "skipped: a.txt (not a JS/TS or HTML file)");
});

test("notesFor gives a member's linked field-notes entries", () => {
  const index = loadIndex();
  const titles = notesFor(index, index.decls["SceneNodeMixin.setBoundVariable"]!).map((n) => n.title);
  assert.deepEqual(titles, ["Paint variable bindings cannot use `node.setBoundVariable('fills', variable)`"]);
});

test("formatSearch puts warnings and notes under each result, and says when nothing matched", () => {
  const lines = formatSearch("q", describeHits(loadIndex(), [{ key: "SceneNodeMixin.setBoundVariable", score: 1 }])).split("\n");
  assert.ok(lines[0]!.startsWith("SceneNodeMixin.setBoundVariable  Binds the provided `field`"), lines[0]);
  assert.ok(lines[1]!.startsWith("  ! field-notes rule paint-bound-variable"), lines[1]);
  assert.ok(lines[3]!.startsWith("  - field notes: Paint variable bindings"), lines[3]);
  assert.equal(formatSearch("zzqxv", []), 'No API members match "zzqxv".');
});
