import { test } from "node:test";
import assert from "node:assert/strict";
import { formatLookup, formatSearch, formatSkipped } from "../src/format.ts";
import { loadIndex } from "../src/index/load.ts";
import { lookup } from "../src/lookup.ts";
import { notesFor, noteUrl } from "../src/notes.ts";
import { describeHits } from "../src/search.ts";

test("formatSkipped says which file and why", () => {
  assert.equal(formatSkipped({ path: "a.txt", reason: "not a JS/TS or HTML file" }), "skipped: a.txt (not a JS/TS or HTML file)");
});

test("notesFor gives a member's linked field-notes entries", () => {
  const index = loadIndex();
  const titles = notesFor(index, index.decls["SceneNodeMixin.setBoundVariable"]!).map((n) => n.title);
  assert.deepEqual(titles, [
    'Passing an id instead of the variable or collection throws under `documentAccess: "dynamic-page"`',
    "Paint variable bindings cannot use `node.setBoundVariable('fills', variable)`",
    "Binding `cornerRadius` binds the four corners, and `setBoundVariable('cornerRadius', null)` doesn't unbind them",
    "Binding `strokeWeight` binds the four sides, and `setBoundVariable('strokeWeight', null)` doesn't unbind them",
    "`setBoundVariable(field, null)` doesn't clear a text binding that covers only part of the text",
    "`strokes = []` drops the variable bindings on the stroke weights",
    "A FLOAT variable bound to `opacity` is read as a percentage",
  ]);
});

test("formatSearch puts warnings and notes under each result, and says when nothing matched", () => {
  const lines = formatSearch("q", describeHits(loadIndex(), [{ key: "SceneNodeMixin.setBoundVariable", kind: "member", score: 1 }])).split("\n");
  assert.ok(lines[0]!.startsWith("SceneNodeMixin.setBoundVariable  Binds the provided `field`"), lines[0]);
  assert.ok(lines[1]!.startsWith("  ! field-notes rule paint-bound-variable"), lines[1]);
  const note = lines.find((l) => l.startsWith("  - field notes: "));
  assert.ok(note?.startsWith("  - field notes: Passing an id instead of the variable or collection"), note);
  assert.equal(formatSearch("zzqxv", []), 'Nothing matches "zzqxv".');
});

test("formatSearch prints a field-notes entry once per answer, under the first result that links it", () => {
  const paintNote = "#paint-variable-bindings-cannot-use-nodesetboundvariablefills-variable";
  const text = formatSearch(
    "q",
    describeHits(loadIndex(), [
      { key: "SceneNodeMixin.setBoundVariable", kind: "member", score: 2 },
      { key: "VariablesAPI.setBoundVariableForPaint", kind: "member", score: 1 },
    ]),
  );
  assert.equal(text.split(paintNote).length - 1, 1, text);
  // An entry only setBoundVariableForPaint links still shows, under it.
  assert.match(text, /field notes: Binding a stroke or fill again to the same variable/);
});

test("formatLookup lists guides before field notes", () => {
  const index = loadIndex();
  const text = formatLookup(lookup(index, "SceneNodeMixin.setBoundVariable"), index);
  const g = text.indexOf("  Guides:\n  - https://developers.figma.com/docs/plugins/working-with-variables");
  assert.ok(g > 0, text);
  assert.ok(g < text.indexOf("  Field notes:"));
});

test("formatLookup prints no Guides block for a member without guides", () => {
  const index = loadIndex();
  assert.ok(!formatLookup(lookup(index, "PluginAPI.createRectangle"), index).includes("Guides:"));
});

test("search results carry guide URLs, printed after field notes", () => {
  const [res] = describeHits(loadIndex(), [{ key: "SceneNodeMixin.setBoundVariable", kind: "member", score: 1 }]);
  assert.ok(res && res.kind !== "entry");
  assert.deepEqual(res.guides, ["https://developers.figma.com/docs/plugins/working-with-variables"]);
  const lines = formatSearch("q", [res]).split("\n");
  assert.equal(lines.at(-1), "  - guide: https://developers.figma.com/docs/plugins/working-with-variables");
});

test("formatSearch prints a guide once per answer, under the first result that links it", () => {
  const url = "https://developers.figma.com/docs/plugins/working-with-variables";
  const hits = describeHits(loadIndex(), [
    { key: "SceneNodeMixin.setBoundVariable", kind: "member", score: 2 },
    { key: "VariablesAPI.setBoundVariableForPaint", kind: "member", score: 1 },
  ]);
  assert.ok(hits.every((h) => h.kind !== "entry" && h.guides.includes(url))); // JSON keeps the full list on every hit
  const text = formatSearch("q", hits);
  assert.equal(text.split(`- guide: ${url}`).length - 1, 1, text);
  // Under the first result: before the second result's own line (its name also appears in the first one's warning).
  assert.ok(text.indexOf(`- guide: ${url}`) < text.indexOf("\nVariablesAPI.setBoundVariableForPaint  "), text);
});

test("formatLookup lists a type's field notes, for aliases and interfaces", () => {
  const composed = { note: "notes/variables-and-tokens.md", entry: "a-composed-colours-opacity-applies-only-when-its-colour-is-fully-opaque" };
  const idx = structuredClone(loadIndex());
  idx.types.VariableComposedColor!.notes = [composed];
  idx.types.PaintStyle!.notes = [composed];
  for (const name of ["VariableComposedColor", "PaintStyle"]) {
    const text = formatLookup(lookup(idx, name), idx);
    assert.match(
      text,
      /\n  Field notes:\n  - A composed colour's opacity applies only when its colour is fully opaque: https:\/\/github\.com\/muloka\/figma-plugin-field-notes\/blob\/v[\d.]+\/notes\/variables-and-tokens\.md#a-composed-colours/,
      name,
    );
  }
});

// An entry stored on a shared declaration is labelled with the type(s) its APIs line named.

const deleted = {
  note: "notes/dynamic-page-and-events.md",
  entry: "a-deleted-component-still-resolves-by-id-with-parent-null-and-removed-false",
  on: ["ComponentNode", "ComponentSetNode"],
};
const paint = { note: "notes/variables-and-tokens.md", entry: "paint-variable-bindings-cannot-use-nodesetboundvariablefills-variable" };
function labelled() {
  const idx = structuredClone(loadIndex());
  idx.decls["BaseNodeMixin.remove"]!.notes = [deleted, paint];
  return idx;
}

test("formatLookup labels an entry with the type it was written for, through a sibling type too", () => {
  const idx = labelled();
  const lines = formatLookup(lookup(idx, "FrameNode.remove"), idx).split("\n");
  assert.ok(
    lines.includes(
      "  - (about ComponentNode, ComponentSetNode) A deleted component still resolves by id, with parent: null and removed: false: " +
        `https://github.com/muloka/figma-plugin-field-notes/blob/${loadIndex().meta.fieldNotes.tag}/${deleted.note}#${deleted.entry}`,
    ),
    lines.join("\n"),
  );
  assert.ok(lines.some((l) => l.startsWith("  - Paint variable bindings cannot use")), lines.join("\n"));
});

test("formatSearch labels an entry after 'field notes', and an unlabelled one prints as before", () => {
  const text = formatSearch("q", describeHits(labelled(), [{ key: "BaseNodeMixin.remove", kind: "member", score: 1 }]));
  assert.match(text, /\n  - field notes \(about ComponentNode, ComponentSetNode\): A deleted component still resolves by id/);
  assert.match(text, /\n  - field notes: Paint variable bindings cannot use/);
});

// Types and field-notes entries as results (stage 2).

const paintNote = "notes/variables-and-tokens.md";
const paintEntry = "paint-variable-bindings-cannot-use-nodesetboundvariablefills-variable";
const paintKey = `${paintNote}#${paintEntry}`;
const paintLine = `field notes: Paint variable bindings cannot use node.setBoundVariable('fills', variable): ${noteUrl(paintNote, paintEntry)}`;

test("formatSearch prints an entry result as one line, and never again under a member, whichever ranks first", () => {
  for (const [entryScore, memberScore] of [
    [2, 1],
    [1, 2],
  ] as const) {
    const hits = [
      { key: paintKey, kind: "entry" as const, score: entryScore },
      { key: "SceneNodeMixin.setBoundVariable", kind: "member" as const, score: memberScore },
    ].sort((a, b) => b.score - a.score);
    const text = formatSearch("q", describeHits(loadIndex(), hits));
    assert.equal(text.split(paintKey).length - 1, 1, text);
    assert.ok(text.split("\n").includes(paintLine), text);
  }
});

test("formatSearch prints a type like a member", () => {
  const lines = formatSearch("q", describeHits(loadIndex(), [{ key: "VariableComposedColor", kind: "type", score: 1 }])).split("\n");
  assert.ok(lines[0]!.startsWith("VariableComposedColor  An authored color value"), lines[0]);
  assert.ok(lines[1]!.startsWith("  - field notes: An alias to a variable of another type throws"), lines[1]);
});
