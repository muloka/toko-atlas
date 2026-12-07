import { test } from "node:test";
import assert from "node:assert/strict";
import { GUIDE_MAP } from "../src/guide-map.ts";
import { loadIndex } from "../src/index/load.ts";
import { resolveChain } from "../src/index/resolve.ts";

const index = loadIndex();
const decls = Object.values(index.decls);
const interfaces = Object.values(index.types).filter((t) => t.kind === "interface");

test("the index has spike 00's counts for typings 1.143.0", () => {
  assert.deepEqual(
    {
      interfaces: interfaces.length,
      typeAliases: Object.keys(index.types).length - interfaces.length,
      declarations: decls.length,
      documented: decls.filter((d) => d.doc).length,
      deprecated: decls.filter((d) => d.deprecated).length,
      inheritedMemberLinks: interfaces.reduce((n, t) => n + (t.kind === "interface" ? Object.keys(t.members).length : 0), 0),
    },
    { interfaces: 262, typeAliases: 129, declarations: 1255, documented: 1067, deprecated: 27, inheritedMemberLinks: 5847 },
  );
});

test("a deprecation's first {@link} is its replacement, qualified to the owner", () => {
  assert.equal(index.decls["PluginAPI.getNodeById"]!.replacement, "PluginAPI.getNodeByIdAsync");
  assert.equal(index.decls["VariablesAPI.getLocalVariables"]!.replacement, "VariablesAPI.getLocalVariablesAsync");
  assert.equal(index.decls["ComponentNode.instances"]!.replacement, "ComponentNode.getInstancesAsync");
  assert.equal(index.decls["BaseStyleMixin.consumers"]!.deprecated, true);
  assert.equal(index.decls["BaseStyleMixin.consumers"]!.replacement, undefined);
});

test("deprecation is tracked per overload", () => {
  const d = index.decls["SceneNodeMixin.setBoundVariable"]!;
  assert.equal(d.deprecated, undefined);
  assert.equal(d.signatures.filter((s) => s.deprecated).length, 1);
  assert.equal(d.replacement, undefined);
});

test("a deprecation that says the call will throw under dynamic-page is flagged", () => {
  const throws = (key: string) => index.decls[key]!.throwsUnderDynamicPage;
  assert.equal(throws("VariablesAPI.getVariableById"), true);
  assert.equal(throws("BaseNonResizableTextMixin.setRangeTextStyleId"), true);
  assert.equal(throws("ComponentNode.instances"), true); // "Accessing this property will throw…"
  assert.equal(throws("PluginAPI.getSlideGrid"), undefined); // deprecated, but doesn't throw
  assert.equal(throws("DeprecatedBackgroundMixin.backgroundStyleId"), undefined); // read-only under dynamic-page, not a throw
  assert.equal(throws("VariablesAPI.getVariableByIdAsync"), undefined);
});

test("a throwing overload is flagged on its own, not its member", () => {
  const d = index.decls["VariablesAPI.createVariable"]!;
  assert.equal(d.throwsUnderDynamicPage, undefined);
  assert.deepEqual(d.signatures.map((s) => s.throwsUnderDynamicPage), [true, undefined]);
});

test("typings 1.143.0 has 20 'will throw under dynamic-page' deprecations: 16 whole members and 4 overloads", () => {
  const members = decls.filter((d) => d.throwsUnderDynamicPage);
  const overloads = decls.filter((d) => !d.throwsUnderDynamicPage).flatMap((d) => d.signatures.filter((s) => s.throwsUnderDynamicPage));
  assert.equal(members.length, 16);
  assert.equal(overloads.length, 4);
  assert.ok(members.every((d) => d.deprecated));
});

test("members whose doc says to call loadAllPagesAsync first under dynamic-page are flagged: DocumentNode's four find methods", () => {
  const keys = Object.keys(index.decls).filter((k) => index.decls[k]!.needsLoadAllPages);
  assert.deepEqual(keys.sort(), [
    "DocumentNode.findAll",
    "DocumentNode.findAllWithCriteria",
    "DocumentNode.findOne",
    "DocumentNode.findWidgetNodesByWidgetId",
  ]);
  // figma.on's doc says it of the documentchange event only, not of the method.
  assert.equal(index.decls["PluginAPI.on"]!.needsLoadAllPages, undefined);
});

test("resolveChain walks from figma through typeRef", () => {
  assert.deepEqual(resolveChain(index, ["figma", "variables", "setBoundVariableForPaint"]), {
    key: "VariablesAPI.setBoundVariableForPaint",
    owner: "VariablesAPI",
    member: "setBoundVariableForPaint",
  });
  assert.deepEqual(resolveChain(index, ["figma", "variables", "getVariableByName"]), {
    missingOn: "VariablesAPI",
    member: "getVariableByName",
  });
});

test("resolveChain resolves inherited members from a type name, and gives up on unknowns", () => {
  assert.deepEqual(resolveChain(index, ["RectangleNode", "fills"]), { key: "MinimalFillsMixin.fills", owner: "MinimalFillsMixin", member: "fills" });
  assert.equal(resolveChain(index, ["node", "fills"]), null);
  assert.equal(resolveChain(index, ["figma", "currentPage", "selection", "length"]), null);
  assert.deepEqual(resolveChain(index, ["figma", "constructor"]), { missingOn: "PluginAPI", member: "constructor" });
});

test("meta records the typings version and the field-notes pin", () => {
  assert.deepEqual(index.meta, {
    typings: "1.143.0",
    fieldNotes: { tag: "v5.10.1", commit: "3dd5f86188f61570d693610772e643da18be74e1" },
  });
  assert.deepEqual(index.globals, { figma: "PluginAPI" });
});

test("decls carry guides from typings links and from GUIDE_MAP", () => {
  const { decls } = index;
  assert.deepEqual(decls["SceneNodeMixin.setBoundVariable"]!.guides, ["working-with-variables"]);
  assert.ok(decls["VariablesAPI.setBoundVariableForPaint"]!.guides?.includes("working-with-variables"));
  assert.ok(decls["PluginAPI.loadAllPagesAsync"]!.guides?.includes("accessing-document"));
  assert.ok(decls["BaseNonResizableTextMixin.setRangeFontName"]!.guides?.includes("working-with-text"));
  assert.equal(decls["PluginAPI.createRectangle"]!.guides, undefined);
  assert.equal(decls["PluginAPI.on"]!.guides, undefined);
});

test("no decl has more than 3 guides", () => {
  for (const [k, d] of Object.entries(index.decls)) assert.ok((d.guides?.length ?? 0) <= 3, k);
});

// Guide pages the typings link today (1.143.0), checked by hand. A typings upgrade that links a new or odd-looking
// page fails here, so a person checks the link once before agents are sent to it.
const TYPINGS_GUIDES = [
  "accessing-document", "adding-pattern-fills-and-strokes", "codegen-plugins", "creating-ui", "css-variables",
  "editing-properties", "manifest", "plugin-parameters", "requiring-payment", "setting-editor-type",
  "textreview-plugins", "working-in-dev-mode", "working-with-component-properties", "working-with-images",
  "working-with-text", "working-with-variables",
];

test("every guide in the index is a known guide page", () => {
  const known = new Set([...TYPINGS_GUIDES, ...Object.keys(GUIDE_MAP)]);
  for (const [k, d] of Object.entries(index.decls)) {
    for (const g of d.guides ?? []) assert.ok(known.has(g), `${k}: ${g} is new; check the link, then add it to TYPINGS_GUIDES`);
  }
});
