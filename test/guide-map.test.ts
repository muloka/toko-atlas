import { test } from "node:test";
import assert from "node:assert/strict";
import { GUIDE_MAP, GUIDE_SKIP, MAX_GUIDES, guideSlugsInDoc, guideUrl, resolveGuides } from "../src/guide-map.ts";
import { loadIndex } from "../src/index/load.ts";

const empty = { doc: "", signatures: [] };

test("guideUrl builds the developers.figma.com page", () => {
  assert.equal(guideUrl("working-with-text"), "https://developers.figma.com/docs/plugins/working-with-text");
});

test("guideSlugsInDoc finds guides, not reference pages, once each", () => {
  const doc =
    "See [a](https://developers.figma.com/docs/plugins/working-with-component-properties/) and " +
    "[b](https://developers.figma.com/docs/plugins/working-with-component-properties#x), " +
    "[c](https://developers.figma.com/docs/plugins/api/node-properties), " +
    "[d](https://developers.figma.com/docs/plugins/manifest).";
  assert.deepEqual(guideSlugsInDoc(doc), ["working-with-component-properties", "manifest"]);
});

test("resolveGuides matches a declaration key or the declaring type exactly", () => {
  assert.deepEqual(resolveGuides("VariablesAPI.getVariableByIdAsync", empty), ["working-with-variables"]);
  assert.deepEqual(resolveGuides("PluginAPI.loadAllPagesAsync", empty), ["accessing-document"]);
  // figma.variables, the entry point an agent looks up while getting oriented.
  assert.deepEqual(resolveGuides("PluginAPI.variables", empty), ["working-with-variables"]);
  assert.deepEqual(resolveGuides("PluginAPI.createRectangle", empty), []);
  // "TextNode" is a pattern; an owner it merely prefixes is not matched.
  assert.deepEqual(resolveGuides("TextNodeX.y", empty), []);
});

test("resolveGuides puts typings links first and keeps at most 3", () => {
  const link = (s: string) => `https://developers.figma.com/docs/plugins/${s}`;
  const decl = { doc: `${link("a")} ${link("b")}`, signatures: [{ text: "", doc: `${link("c")} ${link("d")}` }] };
  assert.deepEqual(resolveGuides("VariablesAPI.x", decl), ["a", "b", "c"]);
  assert.equal(MAX_GUIDES, 3);
});

test("every GUIDE_MAP pattern is a declaration or a declaring type in the index", () => {
  const decls = loadIndex().decls;
  const owners = new Set(Object.keys(decls).map((k) => k.split(".")[0]));
  for (const [slug, patterns] of Object.entries(GUIDE_MAP)) {
    assert.ok(patterns.length > 0, slug);
    for (const p of patterns) assert.ok(Object.hasOwn(decls, p) || owners.has(p), `${slug}: ${p}`);
  }
});

test("resolveGuides drops GUIDE_SKIP's links: figma.on's doc links guides for two niche events only", () => {
  const link = (g: string) => `https://developers.figma.com/docs/plugins/${g}`;
  const doc = `[a](${link("textreview-plugins")}) [b](${link("creating-ui#triggering-drop-events-from-the-ui")})`;
  assert.deepEqual(resolveGuides("PluginAPI.on", { doc, signatures: [] }), []);
  assert.deepEqual(resolveGuides("PluginAPI.once", { doc, signatures: [] }), ["textreview-plugins", "creating-ui"]);
});

test("every GUIDE_SKIP key is a declaration in the index", () => {
  const decls = loadIndex().decls;
  for (const key of Object.keys(GUIDE_SKIP)) assert.ok(Object.hasOwn(decls, key), key);
});

test("GUIDE_MAP covers the reviewed gaps", () => {
  const has = (key: string, slug: string) => assert.ok(resolveGuides(key, empty).includes(slug), `${key}: ${slug}`);
  has("InstanceNode.setProperties", "working-with-component-properties");
  has("InstanceNode.componentProperties", "working-with-component-properties");
  has("DocumentNode.findAllWithCriteria", "accessing-document");
  has("DocumentNode.findWidgetNodesByWidgetId", "accessing-document");
  has("Image.getBytesAsync", "working-with-images");
  has("ExtendedVariableCollection.variableOverrides", "working-with-variables");
  has("ExplicitVariableModesMixin.setExplicitVariableModeForCollection", "working-with-variables");
});
