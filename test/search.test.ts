import { test } from "node:test";
import assert from "node:assert/strict";
import MiniSearch from "minisearch";
import { loadIndex } from "../src/index/load.ts";
import { entryKey, noteUrl } from "../src/notes.ts";
import { describeHits, search, searchWith, summaryLine, typeSummary } from "../src/search.ts";
import { namedFirst } from "../src/search-names.ts";
import { SEARCH_OPTIONS, searchRecords, type SearchRecord } from "../src/search-options.ts";

// Question → acceptable answers, copied from spikes/00-index-prototype/search-eval.mjs.
const CASES: [string, string[]][] = [
  ["bind a variable to a fill", ["VariablesAPI.setBoundVariableForPaint"]],
  ["load a font", ["PluginAPI.loadFontAsync"]],
  ["main component of an instance", ["InstanceNode.getMainComponentAsync"]],
  ["switch to another page", ["PluginAPI.setCurrentPageAsync"]],
  ["export node as png", ["ExportMixin.exportAsync"]],
  ["find node by id", ["PluginAPI.getNodeByIdAsync"]],
  ["combine components into variants", ["PluginAPI.combineAsVariants"]],
  ["store plugin data on a node", ["PluginDataMixin.setPluginData", "PluginDataMixin.setSharedPluginData"]],
  ["create image from bytes", ["PluginAPI.createImage"]],
  ["list local variables", ["VariablesAPI.getLocalVariablesAsync"]],
  ["spacing between auto layout children", ["AutoLayoutMixin.itemSpacing"]],
  ["add a link to text", ["BaseNonResizableTextMixin.setRangeHyperlink"]],
  ["instance component properties", ["InstanceNode.setProperties", "InstanceNode.componentProperties"]],
  ["load all pages", ["PluginAPI.loadAllPagesAsync"]],
];

test("search does at least as well as spike 00: 9 first, 13 in the top three", () => {
  let top1 = 0;
  let top3 = 0;
  for (const [question, want] of CASES) {
    const rank = search(question)
      .filter((h) => h.kind !== "entry")
      .findIndex((h) => want.includes(h.key));
    if (rank === 0) top1++;
    if (rank >= 0 && rank < 3) top3++;
  }
  assert.ok(top1 >= 9, `top1 ${top1}`);
  assert.ok(top3 >= 13, `top3 ${top3}`);
});

test("the prebuilt index answers like a fresh one: the same keys and kinds, and scores equal to 1e-9", () => {
  const fresh = new MiniSearch<SearchRecord>(SEARCH_OPTIONS);
  fresh.addAll(searchRecords(loadIndex()));
  for (const question of [...CASES.map(([q]) => q), "hot reload", "figma.on and figma.off"]) {
    const expected = namedFirst(loadIndex(), question, searchWith(fresh, question));
    const actual = search(question);
    assert.deepEqual(actual.map((h) => [h.key, h.kind]), expected.map((h) => [h.key, h.kind]), question);
    // A loaded index's scores can differ from a fresh one's in the last bits (seen: 3e-14).
    actual.forEach((h, i) => assert.ok(Math.abs(h.score - expected[i]!.score) <= 1e-9 * expected[i]!.score, `${question}: ${h.key}`));
  }
});

test("search drops deprecated members and honours the limits", () => {
  const hits = search("get node by id", { api: 10, entries: 0 });
  assert.equal(hits.length, 10);
  assert.ok(!hits.some((h) => h.kind === "entry"), hits.map((h) => h.key).join(", "));
  assert.ok(!hits.some((h) => loadIndex().decls[h.key]?.deprecated), hits.map((h) => h.key).join(", "));
});

test("searchRecords adds members, then types, then entries, as the prototype does", () => {
  const index = loadIndex();
  const recs = searchRecords(index);
  const m = Object.keys(index.decls).length;
  const t = Object.keys(index.types).length;
  assert.equal(recs.length, m + t + index.notes.length);
  assert.ok(recs.slice(0, m).every((r) => r.kind === "member"));
  assert.ok(recs.slice(m, m + t).every((r) => r.kind === "type"));
  assert.ok(recs.slice(m + t).every((r) => r.kind === "entry"));
  assert.equal(recs[m]!.id, Object.keys(index.types)[0]);
  assert.equal(recs[m + t]!.id, entryKey(index.notes[0]!));
});

test("record fields: a type's empty owner and doc are present; an entry has no member fields", () => {
  const recs = searchRecords(loadIndex());
  const slot = recs.find((r) => r.id === "SlotSettings")!;
  assert.equal(slot.owner, "");
  assert.equal(slot.doc, "");
  const entry = recs.find((r) => r.id.endsWith("#binding-strokeweight-binds-the-four-sides-and-setboundvariablestrokeweight-null-doesnt-unbind-them"))!;
  assert.equal(entry.title, "Binding stroke Weight binds the four sides, and set Bound Variable('stroke Weight', null) doesn't unbind them");
  assert.ok(!("member" in entry) && !("owner" in entry) && !("doc" in entry));
  assert.ok(entry.apis!.includes("Scene Node Mixin set Bound Variable"), entry.apis);
  assert.ok(!entry.body!.includes("Live-probed") && !entry.body!.includes("**APIs:**"));
});

test("search keeps the 5 best API results and the 2 best entries, sorted by score", () => {
  const hits = search("load a font");
  assert.equal(hits.length, 7);
  assert.equal(hits.filter((h) => h.kind === "entry").length, 2);
  assert.equal(hits[0]!.key, "PluginAPI.loadFontAsync");
  hits.slice(1).forEach((h, i) => assert.ok(h.score <= hits[i]!.score));
});

test("a bare camelCase name, or a dotted one, finds its member first among API results", () => {
  const firstApi = (q: string) => search(q).find((h) => h.kind !== "entry")?.key;
  assert.equal(firstApi("getInstancesAsync"), "ComponentNode.getInstancesAsync");
  assert.equal(firstApi("PageNode.loadAsync"), "PageNode.loadAsync");
  assert.equal(firstApi("figma.variables.getVariableByIdAsync"), "VariablesAPI.getVariableByIdAsync");
});

test("a question of only stop words or punctuation finds nothing", () => {
  assert.deepEqual(search("how do I"), []);
  assert.deepEqual(search("?"), []);
});

// Summaries and warnings on results (#6, parts 1 and 2).

const index = loadIndex();
const one = (key: string) => {
  const r = describeHits(index, [{ key, kind: "member", score: 1 }])[0];
  assert.ok(r && r.kind !== "entry");
  return r;
};

test("a trap's warnings: the field-notes rule, and the overload that throws", () => {
  const r = one("SceneNodeMixin.setBoundVariable");
  assert.deepEqual(r.warnings, [
    "field-notes rule paint-bound-variable is about this API; its fix uses VariablesAPI.setBoundVariableForPaint",
    "field-notes rule corner-radius-null-unbind is about this API",
    "field-notes rule stroke-weight-null-unbind is about this API",
    "an overload throws under dynamic-page: setBoundVariable( field: VariableBindableNodeField | VariableBindableTextField, variableId: string | null, ): void",
  ]);
  assert.deepEqual(r.notes, [
    {
      title: 'Passing an id instead of the variable or collection throws under documentAccess: "dynamic-page"',
      url: "https://github.com/muloka/figma-plugin-field-notes/blob/v5.23.0/notes/dynamic-page-and-events.md#passing-an-id-instead-of-the-variable-or-collection-throws-under-documentaccess-dynamic-page",
    },
    {
      title: "Paint variable bindings cannot use node.setBoundVariable('fills', variable)",
      url: "https://github.com/muloka/figma-plugin-field-notes/blob/v5.23.0/notes/variables-and-tokens.md#paint-variable-bindings-cannot-use-nodesetboundvariablefills-variable",
    },
    {
      title: "Binding cornerRadius binds the four corners, and setBoundVariable('cornerRadius', null) doesn't unbind them",
      url: "https://github.com/muloka/figma-plugin-field-notes/blob/v5.23.0/notes/variables-and-tokens.md#binding-cornerradius-binds-the-four-corners-and-setboundvariablecornerradius-null-doesnt-unbind-them",
    },
    {
      title: "Binding strokeWeight binds the four sides, and setBoundVariable('strokeWeight', null) doesn't unbind them",
      url: "https://github.com/muloka/figma-plugin-field-notes/blob/v5.23.0/notes/variables-and-tokens.md#binding-strokeweight-binds-the-four-sides-and-setboundvariablestrokeweight-null-doesnt-unbind-them",
    },
    {
      title: "setBoundVariable(field, null) doesn't clear a text binding that covers only part of the text",
      url: "https://github.com/muloka/figma-plugin-field-notes/blob/v5.23.0/notes/variables-and-tokens.md#setboundvariablefield-null-doesnt-clear-a-text-binding-that-covers-only-part-of-the-text",
      on: ["TextNode"],
    },
    {
      title: "strokes = [] drops the variable bindings on the stroke weights",
      url: "https://github.com/muloka/figma-plugin-field-notes/blob/v5.23.0/notes/variables-and-tokens.md#strokes---drops-the-variable-bindings-on-the-stroke-weights",
    },
    {
      title: "A FLOAT variable bound to opacity is read as a percentage",
      url: "https://github.com/muloka/figma-plugin-field-notes/blob/v5.23.0/notes/variables-and-tokens.md#a-float-variable-bound-to-opacity-is-read-as-a-percentage",
    },
  ]);
});

test("other warnings: a sync read with an async fix, and needs loadAllPagesAsync", () => {
  assert.equal(
    one("InstanceNode.mainComponent").warnings[0],
    "field-notes rule sync-main-component-read is about this API; its fix uses InstanceNode.getMainComponentAsync",
  );
  assert.ok(one("DocumentNode.findAll").warnings.includes("needs await figma.loadAllPagesAsync() first under dynamic-page"));
  assert.deepEqual(one("PluginAPI.loadFontAsync").warnings, []);
});

test("field-notes v5.15.0 and v5.17.0 rules warn on the API they're about, with no replacement", () => {
  assert.deepEqual(one("ComponentNode.getInstancesAsync").warnings, ["field-notes rule get-instances-outside-document is about this API"]);
  assert.deepEqual(one("SlotNode.resetSlot").warnings, ["field-notes rule reset-slot-removed-child is about this API"]);
  assert.deepEqual(one("PluginDataMixin.setPluginData").warnings, ["field-notes rule plugin-data-non-string is about this API"]);
  assert.ok(
    one("MinimalFillsMixin.fills").warnings.includes("field-notes rule image-paint-missing-scale-mode is about this API"),
  );
});

test("the summary skips Note: and @tag lines, falls back to the signature, and is at most 100 characters", () => {
  const slide = summaryLine(index.decls["PluginAPI.createSlide"]!);
  assert.ok(slide.startsWith("By default, the slide gets appended"), slide);
  assert.ok(slide.length <= 100 && slide.endsWith("…"));
  assert.equal(summaryLine(index.decls["VersionHistoryResult.id"]!), "id: string");
});

test("a result's notes carry the label for --json, and only when there is one", () => {
  const idx = structuredClone(index);
  idx.decls["BaseNodeMixin.remove"]!.notes = [
    { note: "notes/dynamic-page-and-events.md", entry: "a-deleted-component-still-resolves-by-id-with-parent-null-and-removed-false", on: ["ComponentNode"] },
    { note: "notes/variables-and-tokens.md", entry: "paint-variable-bindings-cannot-use-nodesetboundvariablefills-variable" },
  ];
  const [r] = describeHits(idx, [{ key: "BaseNodeMixin.remove", kind: "member", score: 1 }]);
  assert.ok(r && r.kind !== "entry");
  assert.deepEqual(r.notes[0]!.on, ["ComponentNode"]);
  assert.equal("on" in r.notes[1]!, false);
});

// Types and field-notes entries as results (stage 2).

test("describeHits describes a type: its summary and linked entries, with empty warnings and guides", () => {
  const [t] = describeHits(index, [{ key: "VariableComposedColor", kind: "type", score: 1 }]);
  assert.ok(t?.kind === "type");
  assert.ok(t.summary.startsWith("An authored color value"), t.summary);
  assert.deepEqual([t.warnings, t.guides], [[], []]);
  assert.deepEqual(t.notes.map((n) => n.title), [
    "An alias to a variable of another type throws, and the old value stays",
    "An alias that would close a loop is ignored without an error",
    "A composed colour's opacity applies only when its colour is fully opaque",
    "A bound paint takes its variable's alpha, and an opacity assigned afterwards lasts only until the colour changes",
  ]);
});

test("typeSummary uses the doc, then a type alias's definition, then 'interface' and the name", () => {
  const slot = typeSummary("SlotSettings", index.types["SlotSettings"]!);
  assert.ok(slot.startsWith("{ stretchChildOnInsert?: boolean") && slot.length <= 100 && slot.endsWith("…"), slot);
  assert.equal(typeSummary("TableCellNode", index.types["TableCellNode"]!), "interface TableCellNode");
});

test("describeHits describes an entry by its title, without backticks, and its link", () => {
  const note = "notes/variables-and-tokens.md";
  const entry = "binding-strokeweight-binds-the-four-sides-and-setboundvariablestrokeweight-null-doesnt-unbind-them";
  const key = entryKey({ note, entry });
  assert.deepEqual(describeHits(index, [{ key, kind: "entry", score: 1 }]), [
    {
      key,
      kind: "entry",
      score: 1,
      title: "Binding strokeWeight binds the four sides, and setBoundVariable('strokeWeight', null) doesn't unbind them",
      url: noteUrl(note, entry),
    },
  ]);
});
