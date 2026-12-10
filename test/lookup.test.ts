import { test } from "node:test";
import assert from "node:assert/strict";
import { loadIndex } from "../src/index/load.ts";
import { lookup } from "../src/lookup.ts";

const index = loadIndex();

test("a figma chain resolves to the member, with its notes", () => {
  const r = lookup(index, "figma.variables.setBoundVariableForPaint");
  assert.equal(r.kind, "member");
  if (r.kind !== "member") return;
  assert.equal(r.key, "VariablesAPI.setBoundVariableForPaint");
  assert.equal(r.via, "VariablesAPI");
  assert.ok(r.notes.length >= 1);
  assert.ok(r.notes.every((n) => n.title && n.body));
});

test("Type.member resolves inherited members, and keeps the doc", () => {
  const r = lookup(index, "InstanceNode.mainComponent");
  assert.equal(r.kind, "member");
  if (r.kind !== "member") return;
  assert.equal(r.key, "InstanceNode.mainComponent");
  assert.match(r.decl.doc, /dynamic-page/);
  const inherited = lookup(index, "RectangleNode.fills");
  assert.deepEqual(inherited.kind === "member" && [inherited.key, inherited.via], ["MinimalFillsMixin.fills", "RectangleNode"]);
});

test("receiver.member with an unknown receiver lists the declarations", () => {
  assert.deepEqual(lookup(index, "node.setBoundVariable"), {
    kind: "candidates",
    query: "node.setBoundVariable",
    keys: ["SceneNodeMixin.setBoundVariable", "TextStyle.setBoundVariable"],
  });
});

test("a type name gives the type", () => {
  const r = lookup(index, "PaintStyle");
  assert.equal(r.kind, "type");
  assert.equal(r.kind === "type" && r.name, "PaintStyle");
});

test("a member the typings don't have is missing, with the type that lacks it", () => {
  assert.deepEqual(lookup(index, "figma.variables.getVariableByName"), {
    kind: "missing",
    query: "figma.variables.getVariableByName",
    missingOn: "VariablesAPI",
    member: "getVariableByName",
  });
  assert.deepEqual(lookup(index, "zzzNothing"), { kind: "missing", query: "zzzNothing" });
});

test("call syntax, ?. and [] in a query resolve like plain names", () => {
  const key = (q: string) => {
    const r = lookup(index, q);
    return r.kind === "member" ? r.key : r.kind === "candidates" ? r.keys : r.kind;
  };
  assert.equal(key("figma.loadFontAsync()"), "PluginAPI.loadFontAsync");
  assert.equal(key("figma.getNodeByIdAsync(id)"), "PluginAPI.getNodeByIdAsync");
  assert.equal(key("figma.variables?.getLocalVariablesAsync"), "VariablesAPI.getLocalVariablesAsync");
  assert.equal(key("node.getMainComponentAsync()"), "InstanceNode.getMainComponentAsync");
  assert.equal(key("figma.currentPage.selection!.length"), "missing");
});

test("a chain through a member with no plain type falls back to the last name", () => {
  for (const q of ["figma.currentPage.selection[0].fills", "figma.currentPage.selection.fills"]) {
    const r = lookup(index, q);
    assert.equal(r.kind, "candidates", q);
    assert.ok(r.kind === "candidates" && r.keys.includes("MinimalFillsMixin.fills"), q);
  }
});

test("a member result carries its guides as full URLs, for --json", () => {
  const index = loadIndex();
  const r = lookup(index, "TextNode.setRangeFontName");
  assert.equal(r.kind, "member");
  assert.deepEqual(r.kind === "member" && r.guides, ["https://developers.figma.com/docs/plugins/working-with-text"]);
  // One guides field, with URLs: the decl's slugs stay in the index.
  assert.equal(r.kind === "member" && r.decl.guides, undefined);
  const none = lookup(index, "figma.createRectangle");
  assert.deepEqual(none.kind === "member" && none.guides, []);
});

const composed = { note: "notes/variables-and-tokens.md", entry: "a-composed-colours-opacity-applies-only-when-its-colour-is-fully-opaque" };

test("a type result carries its linked entries", () => {
  const idx = structuredClone(loadIndex());
  idx.types.VariableComposedColor!.notes = [composed];
  const r = lookup(idx, "VariableComposedColor");
  assert.equal(r.kind, "type");
  assert.deepEqual(r.kind === "type" && r.notes.map((n) => n.entry), [composed.entry]);
  const p = lookup(idx, "PaintStyle");
  assert.deepEqual(p.kind === "type" && p.notes, []);
});

test("lookup VariableComposedColor shows the composed-colour entry (field-notes v5.13.1)", () => {
  const r = lookup(index, "VariableComposedColor");
  assert.equal(r.kind, "type");
  assert.ok(r.kind === "type" && r.notes.some((n) => n.entry === composed.entry), JSON.stringify(r.kind === "type" && r.notes));
});
