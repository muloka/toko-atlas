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
