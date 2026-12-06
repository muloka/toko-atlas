import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadIndex } from "../src/index/load.ts";
import { apiRefsInEntry, parseNoteEntries, slugify } from "../src/notes.ts";
import { dataPath } from "../src/paths.ts";

const index = loadIndex();
const rules: { note: string; entry: string }[] = JSON.parse(readFileSync(dataPath("lint-rules.json"), "utf8")).rules;

test("slugify follows GitHub's anchors, with -1, -2 for repeats", () => {
  const seen = new Map<string, number>();
  assert.equal(slugify("`figma.on('documentchange')` requires `await` — first!", seen), "figmaondocumentchange-requires-await--first");
  assert.equal(slugify("Same", seen), "same");
  assert.equal(slugify("Same", seen), "same-1");
  assert.equal(slugify("Same", seen), "same-2");
});

test("parseNoteEntries: ### entries outside code fences, each running to the next ### or ##", () => {
  const md = [
    "# Title",
    "## Section",
    "### One `a.b`",
    "body one",
    "```js",
    "### not a heading",
    "```",
    "#### Still one",
    "### Two",
    "body two",
    "## Next",
    "after",
    "### Section",
  ].join("\n");
  const entries = parseNoteEntries("notes/x.md", md);
  assert.deepEqual(
    entries.map((e) => [e.note, e.entry, e.title]),
    [
      ["notes/x.md", "one-ab", "One `a.b`"],
      ["notes/x.md", "two", "Two"],
      ["notes/x.md", "section-1", "Section"],
    ],
  );
  assert.equal(entries[0]!.body, "body one\n```js\n### not a heading\n```\n#### Still one");
  assert.equal(entries[1]!.body, "body two");
});

test("every rule's note#entry is a parsed entry anchor", () => {
  const anchors = new Set(index.notes.map((e) => `${e.note}#${e.entry}`));
  for (const r of rules) assert.ok(anchors.has(`${r.note}#${r.entry}`), `${r.note}#${r.entry}`);
});

test("73 entries across 14 note files (field-notes v5.2.0)", () => {
  assert.equal(index.notes.length, 73);
  assert.equal(new Set(index.notes.map((e) => e.note)).size, 14);
});

test("the paint-bound-variable entry links both setBoundVariable APIs", () => {
  const rule = rules.find((r) => r.entry.startsWith("paint-variable-bindings"))!;
  const linked = Object.entries(index.decls)
    .filter(([, d]) => d.notes?.some((n) => n.note === rule.note && n.entry === rule.entry))
    .map(([key]) => key);
  assert.ok(linked.includes("VariablesAPI.setBoundVariableForPaint"), linked.join(", "));
  assert.ok(linked.includes("SceneNodeMixin.setBoundVariable"), linked.join(", "));
});

test("apiRefsInEntry: chains, Type.member, receiver.member and bare names with at most 5 owners", () => {
  assert.deepEqual(apiRefsInEntry("Use `figma.variables.setBoundVariableForPaint()` here.", index), ["VariablesAPI.setBoundVariableForPaint"]);
  assert.deepEqual(apiRefsInEntry("See `InstanceNode.mainComponent`.", index), ["InstanceNode.mainComponent"]);
  assert.deepEqual(apiRefsInEntry("`rect.setBoundVariable('fills', v)`", index).sort(), ["SceneNodeMixin.setBoundVariable", "TextStyle.setBoundVariable"]);
  assert.equal(apiRefsInEntry("`fills`", index).length, 4);
  assert.deepEqual(apiRefsInEntry("`name`, `id`, `type`, `node.name`, `'fills'`", index), []);
});

test("name, id and type don't link even in a full chain: notes use them in examples, not as their subject", () => {
  // field-notes v5.2.0's closePlugin entry has `figma.currentPage.name` as example code.
  assert.deepEqual(apiRefsInEntry("`figma.currentPage.name`, `figma.root.id`, `figma.currentPage.type`", index), []);
  assert.deepEqual(apiRefsInEntry("`figma.currentPage.selection`", index), ["PageNode.selection"]);
});

test("no note links a bare name, id or type", () => {
  for (const [key, d] of Object.entries(index.decls)) {
    if (/\.(name|id|type)$/.test(key)) assert.equal(d.notes, undefined, key);
  }
});
