// Lookup first (docs/2026-12-14-lookup-first-design.md): a code name in a question that lookup resolves to one member
// or type comes first among search's API results.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadIndex } from "../src/index/load.ts";
import { search } from "../src/search.ts";
import { codeNames, resolveName } from "../src/search-names.ts";

const index = loadIndex();
const firstApi = (q: string) => search(q).find((h) => h.kind !== "entry")?.key;
const namedKeys = (q: string) => search(q).filter((h) => h.named).map((h) => h.key);

test("codeNames reads code names in question order, and never a plain word", () => {
  const cases: [string, string[]][] = [
    ["my figma.on('run') handler never fires", ["figma.on"]],
    ["`await figma.loadAllPagesAsync()`", ["figma.loadAllPagesAsync"]],
    ["surrogate `from`", ["from"]],
    ["`figma.on('close', () => {})`", ["figma.on"]],
    ["selection[0]?.fills is mixed", ["selection[0]?.fills"]],
    ["why does flatten() destroy input nodes", ["flatten"]],
    ["use getNodeById", ["getNodeById"]],
    ["RGBA color format", ["RGBA"]],
    ["UIAPI is undefined", ["UIAPI"]],
    ["RGBA?", ["RGBA"]],
    ["flatten", ["flatten"]],
    ["Variable binding on text", []],
    ["set auto layout spacing (gap) between children", []],
    ["How do I use figma.on?", ["figma.on"]],
    ["figma.ui.on, figma.ui.off.", ["figma.ui.on", "figma.ui.off"]],
  ];
  for (const [question, names] of cases) assert.deepEqual(codeNames(index, question), names, question);
});

test("resolveName resolves like lookup, behind the two guards", () => {
  const cases: [string, ReturnType<typeof resolveName>][] = [
    ["figma.on", { key: "PluginAPI.on", kind: "member" }],
    ["figma.ui.on", { key: "UIAPI.on", kind: "member" }],
    ["figma.getNodeById", { key: "PluginAPI.getNodeByIdAsync", kind: "member" }],
    ["instance.mainComponent", { key: "InstanceNode.mainComponent", kind: "member" }],
    ["RGBA", { key: "RGBA", kind: "type" }],
    ["UIAPI", { key: "UIAPI", kind: "type" }],
  ];
  const nothing = [
    ...["console.error", "response.status", "node.bounds", "node.on", "fontName", "rgba", "setBoundVariable"],
    ...["LayoutMixin.constrainProportions", "selection[0]?.fills"],
  ];
  for (const name of nothing) cases.push([name, null]);
  for (const [name, expected] of cases) assert.deepEqual(resolveName(index, name), expected, name);
});

test("the nine names with an ignored word come first among API results", () => {
  const cases: [string, string][] = [
    ["figma.on", "PluginAPI.on"],
    ["figma.ui.on", "UIAPI.on"],
    ["figma.codegen.on", "CodegenAPI.on"],
    ["figma.parameters.on", "ParametersAPI.on"],
    ["figma.devResources.on", "DevResourcesAPI.on"],
    ["PageNode.on", "PageNode.on"],
    ["RGBA.a", "RGBA.a"],
    ["GridTrackReorderEntry.from", "GridTrackReorderEntry.from"],
    ["GridTrackReorderEntry.to", "GridTrackReorderEntry.to"],
  ];
  for (const [name, key] of cases) assert.equal(firstApi(name), key, name);
});

test("a resolved name comes first among API results", () => {
  const cases: [string, string][] = [
    ["figma.getNodeById", "PluginAPI.getNodeByIdAsync"],
    ["RGBA color format", "RGBA"],
    ["why does flatten() destroy input nodes", "PluginAPI.flatten"],
    ["my figma.on('run') handler never fires", "PluginAPI.on"],
    ["`await figma.loadAllPagesAsync()`", "PluginAPI.loadAllPagesAsync"],
    ["How do I use figma.on?", "PluginAPI.on"],
  ];
  for (const [question, key] of cases) assert.equal(firstApi(question), key, question);
});

test("words that only look like code name nothing they don't mean", () => {
  const cases: [string, string[]][] = [
    ["console.error in code.js", []],
    ["fetch response.status in plugin", []],
    ["Variable binding on text", []],
    ["node.on", []],
    ["`rgba`", []],
    ["`fontname`", []],
    ["node.bounds vs absoluteBoundingBox", ["DimensionAndPositionMixin.absoluteBoundingBox"]],
    ["fontName returns figma.mixed", ["PluginAPI.mixed"]],
  ];
  for (const [question, keys] of cases) assert.deepEqual(namedKeys(question), keys, question);
});

test("a plain word before a parenthetical isn't a call", () => {
  for (const q of ["set auto layout spacing (gap) between children", "add a text link (hyperlink) to a range", "plugin throws error (not a function)"]) {
    assert.deepEqual(namedKeys(q), [], q);
  }
});

test("a snippet in backticks is read like code outside them, not word by word", () => {
  const cases: [string, string[]][] = [
    ["`try { await figma.loadFontAsync(font) } catch (error) { figma.notify(String(error)) }`", ["PluginAPI.loadFontAsync", "PluginAPI.notify"]],
    ["why does `for (const item of items) {…}` throw", []],
    ["`figma.on('close', () => {})`", ["PluginAPI.on"]],
    ["`figma.ui.postMessage({ type: 'done', code })`", ["UIAPI.postMessage"]],
  ];
  for (const [question, keys] of cases) assert.deepEqual(namedKeys(question), keys, question);
});

test("a deprecated member without a replacement names nothing", () => {
  const name = "LayoutMixin.constrainProportions";
  const decl = index.decls[name]!;
  assert.ok(decl.deprecated && !decl.replacement, `${name} should be deprecated with no replacement`);
  assert.deepEqual(namedKeys(name), []);
  assert.ok(search(name).every((h) => h.key !== name));
});

test("named results take API places in question order; entries keep theirs", () => {
  assert.deepEqual(namedKeys("figma.on and figma.off"), ["PluginAPI.on", "PluginAPI.off"]);
  assert.deepEqual(namedKeys("figma.ui.on, figma.ui.off."), ["UIAPI.on", "UIAPI.off"]);
  assert.deepEqual(namedKeys("figma.getNodeById vs figma.getNodeByIdAsync"), ["PluginAPI.getNodeByIdAsync"]);
  assert.deepEqual(namedKeys("figma.ui.on and UIAPI.on"), ["UIAPI.on"]);

  // The ranking finds only an entry here, so the named member goes after it, with score 0.
  const surrogate = search("surrogate `from`");
  assert.deepEqual(surrogate.map((h) => h.kind), ["entry", "member"]);
  assert.deepEqual(surrogate[1], { key: "GridTrackReorderEntry.from", kind: "member", score: 0, named: true });

  for (const q of ["my figma.on('run') handler never fires", "figma.getNodeById returns null"]) {
    assert.equal(search(q)[0]!.kind, "entry", q);
  }
  assert.ok(!search("hot reload").some((h) => h.named));
  const noApi = search("figma.on and figma.off", { api: 0 });
  assert.ok(noApi.length > 0 && noApi.every((h) => h.kind === "entry" && !h.named));
});

test("more names than API places: the first five are named", () => {
  const q = "figma.on figma.off figma.once figma.ui.on figma.ui.off figma.ui.once";
  assert.deepEqual(namedKeys(q), ["PluginAPI.on", "PluginAPI.off", "PluginAPI.once", "UIAPI.on", "UIAPI.off"]);
  assert.equal(search(q).filter((h) => h.kind !== "entry").length, 5);
});

test("every live member by Owner.member and every type by its name comes first among API results", () => {
  const names = [...Object.keys(index.decls).filter((k) => !index.decls[k]!.deprecated), ...Object.keys(index.types)];
  assert.ok(names.length > 1600, `${names.length} names`);
  const misses = names.filter((name) => firstApi(name) !== name);
  assert.deepEqual(misses, []);
});
