import { test } from "node:test";
import assert from "node:assert/strict";
import { formatSkipped } from "../src/format.ts";
import { loadIndex } from "../src/index/load.ts";
import { notesFor } from "../src/notes.ts";

test("formatSkipped says which file and why", () => {
  assert.equal(formatSkipped({ path: "a.txt", reason: "not a JS/TS or HTML file" }), "skipped: a.txt (not a JS/TS or HTML file)");
});

test("notesFor gives a member's linked field-notes entries", () => {
  const index = loadIndex();
  const titles = notesFor(index, index.decls["SceneNodeMixin.setBoundVariable"]!).map((n) => n.title);
  assert.deepEqual(titles, ["Paint variable bindings cannot use `node.setBoundVariable('fills', variable)`"]);
});
