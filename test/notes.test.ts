import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadIndex } from "../src/index/load.ts";
import type { NoteEntry } from "../src/index/types.ts";
import { apiRefsInEntry, entryLinks, NoteFormatError, parseNoteEntries, slugify } from "../src/notes.ts";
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

// The APIs line (field-notes README, "The APIs bullet")

const md = (...lines: string[]) => ["## S", "### One", ...lines].join("\n");
const one = (...lines: string[]) => parseNoteEntries("notes/x.md", md(...lines))[0]!;

test("parseNoteEntries reads the APIs line: code spans, a trailing call dropped", () => {
  const e = one("- **Live-probed:** today", "- **APIs:** `ComponentNode.createInstance`, `figma.getNodeByIdAsync()`", "body");
  assert.deepEqual(e.apis, ["ComponentNode.createInstance", "figma.getNodeByIdAsync"]);
  assert.match(e.body, /\*\*APIs:\*\*/);
});

test("parseNoteEntries: `none` in any case, and no line at all", () => {
  assert.equal(one("- **APIs:** none").apis, "none");
  assert.equal(one("- **APIs:** None").apis, "none");
  assert.equal(one("no line here").apis, undefined);
});

test("parseNoteEntries ignores an APIs line inside fenced code", () => {
  assert.equal(one("```md", "- **APIs:** `PluginAPI.currentPage`", "```").apis, undefined);
});

test("parseNoteEntries rejects a malformed or repeated APIs line, naming the entry", () => {
  assert.throws(() => one("- **APIs:** TBD"), (e: unknown) => e instanceof NoteFormatError && e.message.startsWith("notes/x.md#one: "));
  assert.throws(() => one("- **APIs:** none", "- **APIs:** `PluginAPI.currentPage`"), NoteFormatError);
});

test("every rule's note#entry is a parsed entry anchor", () => {
  const anchors = new Set(index.notes.map((e) => `${e.note}#${e.entry}`));
  for (const r of rules) assert.ok(anchors.has(`${r.note}#${r.entry}`), `${r.note}#${r.entry}`);
});

test("122 entries across 14 note files (field-notes v5.23.0)", () => {
  assert.equal(index.notes.length, 122);
  assert.equal(new Set(index.notes.map((e) => e.note)).size, 14);
});

// Links from the pinned notes' APIs lines (#6 part 4). Code-span matching would fail each of these.

const refsOf = (key: string) => index.decls[key]!.notes ?? [];

test("every pinned entry has an APIs line", () => {
  assert.deepEqual(index.notes.filter((e) => e.apis === undefined).map((e) => e.entry), []);
});

test("the deleted-component entry links what it's about, labelled, and nothing it only mentions", () => {
  const anchor = "a-deleted-component-still-resolves-by-id-with-parent-null-and-removed-false";
  const ref = (key: string) => refsOf(key).find((n) => n.entry === anchor);
  assert.ok(ref("ComponentNode.createInstance"));
  assert.ok(ref("ChildrenMixin.appendChild")?.on?.includes("ComponentNode"), JSON.stringify(ref("ChildrenMixin.appendChild")));
  assert.equal(ref("BuzzAPI.createInstance"), undefined);
  assert.equal(ref("TableCellNode.parent"), undefined);
});

test("TextPathNode.textStyleId carries TextNode.textStyleId's entries, labelled TextNode", () => {
  const entries = (key: string) => refsOf(key).map((n) => n.entry).sort();
  assert.ok(entries("TextNode.textStyleId").length > 0);
  assert.deepEqual(entries("TextPathNode.textStyleId"), entries("TextNode.textStyleId"));
  assert.ok(refsOf("TextPathNode.textStyleId").every((n) => n.on?.includes("TextNode")));
});

test("TimerAPI.start no longer carries the font-segments entry, nor fontName the postMessage one", () => {
  assert.ok(!refsOf("TimerAPI.start").some((n) => n.entry.startsWith("each-segment-from-getstyledtextsegmentsfontname")));
  const postMessage = "figmauipostmessage-sends-map-set-and-date-as--and-throws-on-functions-and-figmamixed";
  assert.ok(!refsOf("BaseNonResizableTextMixin.fontName").some((n) => n.entry === postMessage));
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

test("fallback matching never links name, id or type", () => {
  for (const e of index.notes.filter((n) => n.apis === undefined)) {
    for (const { key } of entryLinks(e, index).decls) assert.ok(!/\.(name|id|type)$/.test(key), `${e.entry}: ${key}`);
  }
});

// Links from an entry's APIs line

const entry = (apis?: string[] | "none", body = ""): NoteEntry => ({ note: "notes/x.md", entry: "x", title: "X", body, ...(apis ? { apis } : {}) });

test("entryLinks: a list links exactly its names, inherited members to their declaring type", () => {
  assert.deepEqual(entryLinks(entry(["ComponentNode.createInstance", "ComponentNode.appendChild", "figma.getNodeByIdAsync"]), index), {
    decls: [
      { key: "ComponentNode.createInstance", on: [] },
      { key: "ChildrenMixin.appendChild", on: ["ComponentNode"] },
      { key: "PluginAPI.getNodeByIdAsync", on: [] },
    ],
    types: [],
  });
  // A longer chain is labelled with the type its walk reached.
  assert.deepEqual(entryLinks(entry(["figma.currentPage.appendChild"]), index).decls, [{ key: "ChildrenMixin.appendChild", on: ["PageNode"] }]);
  assert.deepEqual(entryLinks(entry(["VariableComposedColor"]), index), { decls: [], types: ["VariableComposedColor"] });
});

test("entryLinks: two names for one declaration link once, with both labels; a list may name name, id or type", () => {
  assert.deepEqual(entryLinks(entry(["ComponentNode.appendChild", "FrameNode.appendChild"]), index).decls, [
    { key: "ChildrenMixin.appendChild", on: ["ComponentNode", "FrameNode"] },
  ]);
  assert.deepEqual(entryLinks(entry(["BaseNodeMixin.name"]), index).decls, [{ key: "BaseNodeMixin.name", on: [] }]);
});

test("entryLinks: none links nothing; no list falls back to code-span matching", () => {
  const body = "Use `figma.variables.setBoundVariableForPaint()` here.";
  assert.deepEqual(entryLinks(entry("none", body), index), { decls: [], types: [] });
  assert.deepEqual(entryLinks(entry(undefined, body), index), { decls: [{ key: "VariablesAPI.setBoundVariableForPaint", on: [] }], types: [] });
});

test("entryLinks: a member a node type declares itself also links the other node types that declare it, labelled", () => {
  assert.deepEqual(entryLinks(entry(["TextNode.textStyleId"]), index).decls, [
    { key: "TextNode.textStyleId", on: [] },
    { key: "TextPathNode.textStyleId", on: ["TextNode"] },
  ]);
  const clones = entryLinks(entry(["RectangleNode.clone"]), index).decls;
  assert.equal(clones.length, 35);
  assert.deepEqual(clones[0], { key: "RectangleNode.clone", on: [] });
  assert.ok(clones.slice(1).every((d) => d.key.endsWith(".clone") && d.on.join() === "RectangleNode"), JSON.stringify(clones));
});

test("entryLinks: spreading stays among node types, and a name listed on its own declaring type is unlabelled", () => {
  // BuzzAPI isn't a node type.
  assert.deepEqual(entryLinks(entry(["ComponentNode.createInstance"]), index).decls, [{ key: "ComponentNode.createInstance", on: [] }]);
  const both = entryLinks(entry(["RectangleNode.clone", "FrameNode.clone"]), index).decls;
  assert.deepEqual(both.find((d) => d.key === "FrameNode.clone"), { key: "FrameNode.clone", on: [] });
  assert.deepEqual(both.find((d) => d.key === "PageNode.clone")!.on, ["RectangleNode", "FrameNode"]);
  assert.deepEqual(entryLinks(entry(["ComponentNode.appendChild", "ChildrenMixin.appendChild"]), index).decls, [
    { key: "ChildrenMixin.appendChild", on: [] },
  ]);
});

test("entryLinks rejects a name the typings don't have, naming the entry and the name", () => {
  for (const bad of ["ComponentNode.createInstanse", "variableComposedColor", "figma"]) {
    assert.throws(() => entryLinks(entry([bad]), index), (e: unknown) => e instanceof NoteFormatError && e.message.includes(`notes/x.md#x: "${bad}"`), bad);
  }
});

test("figma.clientStorage itself carries its quota and sharing entries (field-notes v5.23.0)", () => {
  const entries = refsOf("PluginAPI.clientStorage").map((n) => n.entry);
  assert.ok(entries.some((e) => e.startsWith("figmaclientstorage-has-a-5-mb-quota")), entries.join(", "));
  assert.ok(entries.includes("figmaclientstorage-is-shared-across-files-for-the-same-plugin"), entries.join(", "));
});

test("v5.11.0's two entries reach the side weights and a solid paint's opacity", () => {
  const sides = "binding-strokeweight-binds-the-four-sides-and-setboundvariablestrokeweight-null-doesnt-unbind-them";
  for (const side of ["strokeTopWeight", "strokeRightWeight", "strokeBottomWeight", "strokeLeftWeight"]) {
    const entries = refsOf(`IndividualStrokesMixin.${side}`).map((n) => n.entry);
    assert.ok(entries.includes(sides), `${side}: ${entries.join(", ")}`);
  }
  const entries = refsOf("SolidPaint.opacity").map((n) => n.entry);
  assert.ok(entries.some((e) => e.startsWith("a-bound-paint-takes-its-variables-alpha")), entries.join(", "));
});

test("v5.12.0's three entries reach setValueForMode, addMode and scopes", () => {
  const has = (key: string, prefix: string) => {
    const entries = refsOf(key).map((n) => n.entry);
    assert.ok(entries.some((e) => e.startsWith(prefix)), `${key}: ${entries.join(", ")}`);
  };
  has("Variable.setValueForMode", "a-new-variable-has-a-value-in-every-mode");
  has("VariableCollection.addMode", "a-new-variable-has-a-value-in-every-mode");
  has("Variable.setValueForMode", "setvalueformode-throws-for-a-mode-outside");
  has("VariableCollection.removeMode", "setvalueformode-throws-for-a-mode-outside");
  has("Variable.scopes", "assigning-scopes-that-dont-fit");
});

test("v5.13.0's six Slots entries reach the slot members they're about", () => {
  const has = (key: string, prefix: string) => {
    const entries = refsOf(key).map((n) => n.entry);
    assert.ok(entries.some((e) => e.startsWith(prefix)), `${key}: ${entries.join(", ")}`);
  };
  has("ComponentNode.createSlot", "createslot-on-each-variant-makes-a-separate-slot-property");
  has("BaseNodeMixin.name", "renaming-a-slot-layer-renames-its-property");
  has("InstanceNode.removeOverrides", "an-instances-slot-content-isnt-an-override");
  has("SlotNode.resetSlot", "resetslot-on-an-edited-slot");
  has("SlotNode.limitViolations", "a-slot-property-has-no-defaultvalue");
  has("ChildrenMixin.appendChild", "a-slot-put-inside-another-slot");
});

test("v5.14.0 and v5.16.0's eight entries reach the members they're about", () => {
  const has = (key: string, prefix: string) => {
    const entries = refsOf(key).map((n) => n.entry);
    assert.ok(entries.some((e) => e.startsWith(prefix)), `${key}: ${entries.join(", ")}`);
  };
  has("FrameNode.type", "a-frame-bound-to-a-slot-property-becomes-a-slot");
  has("BaseNodeMixin.removed", "removing-a-frame-or-section-that-holds-a-component");
  has("InstanceNode.setProperties", "editing-whats-inside-an-instances-slot");
  has("DimensionAndPositionMixin.x", "an-instance-cant-move-its-own-layers");
  has("InstanceNode.componentProperties", "a-layer-inside-a-slot-cant-be-linked");
  has("GridLayoutMixin.gridColumnCount", "a-slot-cant-use-grid-layout");
  has("ExportMixin.exportAsync", "json_rest_v1-exports-include-slot-children");
  has("ComponentNode.getInstancesAsync", "getinstancesasync-returns-copies-outside-the-document");
});

test("on another node's type, the frame-bound-slot entry is labelled (about FrameNode)", () => {
  const n = refsOf("StickyNode.type").find((e) => e.entry.startsWith("a-frame-bound-to-a-slot-property-becomes-a-slot"));
  assert.deepEqual(n?.on, ["FrameNode"]);
});

test("v5.18.0–v5.20.0's three entries reach the members they're about", () => {
  const has = (key: string, prefix: string) => {
    const entries = refsOf(key).map((n) => n.entry);
    assert.ok(entries.some((e) => e.startsWith(prefix)), `${key}: ${entries.join(", ")}`);
  };
  has("ChildrenMixin.children", "reading-children-on-a-page-the-plugin-hasnt-loaded");
  has("PageNode.loadAsync", "reading-children-on-a-page-the-plugin-hasnt-loaded");
  has("PluginAPI.loadAllPagesAsync", "reading-children-on-a-page-the-plugin-hasnt-loaded");
  has("DropShadowEffect.spread", "a-shadows-spread-is-drawn-only-on-rectangles");
  has("InnerShadowEffect.spread", "a-shadows-spread-is-drawn-only-on-rectangles");
  has("VariablesAPI.setBoundVariableForEffect", "binding-a-shadows-colour-again-to-the-same-variable");
  has("BlendMixin.setEffectStyleIdAsync", "shadows-stack-in-array-order");
});

test("on a frame's children, the unloaded-page entry is labelled (about PageNode)", () => {
  const n = refsOf("ChildrenMixin.children").find((e) => e.entry.startsWith("reading-children-on-a-page-the-plugin-hasnt-loaded"));
  assert.deepEqual(n?.on, ["PageNode"]);
});

test("v5.21.0–v5.23.0's seven variable entries reach the members they're about", () => {
  const has = (key: string, prefix: string) => {
    const entries = refsOf(key).map((n) => n.entry);
    assert.ok(entries.some((e) => e.startsWith(prefix)), `${key}: ${entries.join(", ")}`);
  };
  has("VariablesAPI.createVariable", "plugins-can-create-and-set-easing-and-timing-variables");
  has("Variable.setValueForMode", "an-alias-to-a-variable-of-another-type-throws");
  has("Variable.setValueForMode", "an-alias-that-would-close-a-loop-is-ignored");
  has("VariablesAPI.getVariableByIdAsync", "a-removed-variable-can-still-be-aliased");
  has("VariablesAPI.createVariableCollection", "two-collections-or-two-modes-can-share-a-name");
  has("PluginAPI.getNodeByIdAsync", "an-id-is-unique-only-within-its-file");
  has("VariablesAPI.importVariableByKeyAsync", "a-library-variables-id-changes");
});

test("lookup's MotionEasing type carries the easing and timing entry", () => {
  assert.ok(index.types.MotionEasing?.notes?.some((n) => n.entry.startsWith("plugins-can-create-and-set-easing")));
});
