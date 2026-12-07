// Which Figma guide pages (developers.figma.com/docs/plugins/<slug>) go with which API members. The build adds these
// to the guides a member's own typings doc links (docs/2026-12-06-guide-links-design.md). A pattern is a declaration
// key (Owner.member) or a declaring type, which covers the members declared there, not inherited ones.
// test/guide-map.test.ts checks every name against the index.
import type { Decl } from "./index/types.ts";

export const GUIDE_MAP: Record<string, string[]> = {
  "working-with-variables": ["VariablesAPI", "Variable", "VariableCollection", "PluginAPI.variables"],
  "accessing-document": [
    "PluginAPI.loadAllPagesAsync",
    "PluginAPI.getNodeByIdAsync",
    "PluginAPI.setCurrentPageAsync",
    "PageNode.loadAsync",
  ],
  "working-with-text": ["BaseNonResizableTextMixin", "NonResizableTextMixin", "TextNode", "PluginAPI.listAvailableFontsAsync"],
  "creating-ui": ["UIAPI", "PluginAPI.showUI", "PluginAPI.ui"],
  "working-with-component-properties": ["ComponentPropertiesMixin"],
  "working-with-images": ["PluginAPI.createImageAsync", "PluginAPI.getImageByHash"],
  "requiring-payment": ["PaymentsAPI", "PluginAPI.payments"],
  "codegen-plugins": ["CodegenAPI", "PluginAPI.codegen"],
  "textreview-plugins": ["TextReviewAPI", "PluginAPI.textreview"],
  "plugin-parameters": ["ParametersAPI"],
};

export const MAX_GUIDES = 3;

const GUIDE_BASE = "https://developers.figma.com/docs/plugins/";
// A guide page, not an API reference page (those live under /api/). Anchors and trailing slashes aren't captured.
const GUIDE_LINK = /https:\/\/developers\.figma\.com\/docs\/plugins\/(?!api\/)([a-z0-9-]+)/g;

export function guideUrl(slug: string): string {
  return GUIDE_BASE + slug;
}

/** Guide slugs linked in a doc, in order of first appearance, each once. */
export function guideSlugsInDoc(text: string): string[] {
  return [...new Set([...text.matchAll(GUIDE_LINK)].map((m) => m[1]!))];
}

/** A declaration's guides: those its docs link, then GUIDE_MAP matches, each once, at most MAX_GUIDES. */
export function resolveGuides(key: string, decl: Pick<Decl, "doc" | "signatures">): string[] {
  const owner = key.split(".")[0];
  const linked = [decl.doc, ...decl.signatures.map((s) => s.doc ?? "")].flatMap(guideSlugsInDoc);
  const mapped = Object.entries(GUIDE_MAP)
    .filter(([, patterns]) => patterns.some((p) => p === key || p === owner))
    .map(([slug]) => slug);
  return [...new Set([...linked, ...mapped])].slice(0, MAX_GUIDES);
}
