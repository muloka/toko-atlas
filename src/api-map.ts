// Which typings APIs each field-notes rule is about, and their replacements. Kept in Atlas, keyed by rule id
// (docs/2026-12-05-vision.md, question 4). test/api-map.test.ts checks every name against the index.

export interface ApiMapEntry {
  api: string;
  replacement?: string;
}

const styles = (kind: string): ApiMapEntry => ({
  api: `PluginAPI.getLocal${kind}Styles`,
  replacement: `PluginAPI.getLocal${kind}StylesAsync`,
});

export const API_MAP: Record<string, ApiMapEntry[]> = {
  "sync-get-node-by-id": [{ api: "PluginAPI.getNodeById", replacement: "PluginAPI.getNodeByIdAsync" }],
  "sync-get-style-by-id": [{ api: "PluginAPI.getStyleById", replacement: "PluginAPI.getStyleByIdAsync" }],
  "sync-current-page-assign": [{ api: "PluginAPI.currentPage", replacement: "PluginAPI.setCurrentPageAsync" }],
  "sync-get-local-styles": ["Paint", "Text", "Effect", "Grid"].map(styles),
  "sync-style-id-assign": [
    { api: "MinimalFillsMixin.fillStyleId", replacement: "MinimalFillsMixin.setFillStyleIdAsync" },
    { api: "MinimalStrokesMixin.strokeStyleId", replacement: "MinimalStrokesMixin.setStrokeStyleIdAsync" },
    { api: "BlendMixin.effectStyleId", replacement: "BlendMixin.setEffectStyleIdAsync" },
    { api: "TextNode.textStyleId", replacement: "TextNode.setTextStyleIdAsync" },
    { api: "BaseFrameMixin.gridStyleId", replacement: "BaseFrameMixin.setGridStyleIdAsync" },
  ],
  "sync-main-component-read": [{ api: "InstanceNode.mainComponent", replacement: "InstanceNode.getMainComponentAsync" }],
  "paint-bound-variable": [{ api: "SceneNodeMixin.setBoundVariable", replacement: "VariablesAPI.setBoundVariableForPaint" }],
  // field-notes v5.15.0 and v5.17.0. The worker-global-* rules are about JavaScript globals, not typings members.
  "plugin-data-non-string": [{ api: "PluginDataMixin.setPluginData" }],
  "close-plugin-without-return": [{ api: "PluginAPI.closePlugin" }],
  "fill-before-append": [{ api: "LayoutMixin.layoutSizingHorizontal" }, { api: "LayoutMixin.layoutSizingVertical" }],
  "corner-radius-null-unbind": [{ api: "SceneNodeMixin.setBoundVariable" }],
  "stroke-weight-null-unbind": [{ api: "SceneNodeMixin.setBoundVariable" }],
  "effect-binding-spread": [{ api: "VariablesAPI.setBoundVariableForEffect" }],
  "effect-missing-visible": [{ api: "BlendMixin.effects" }],
  "gradient-missing-transform": [{ api: "MinimalFillsMixin.fills" }, { api: "MinimalStrokesMixin.strokes" }],
  "image-paint-missing-scale-mode": [{ api: "MinimalFillsMixin.fills" }, { api: "MinimalStrokesMixin.strokes" }],
  "vector-path-missing-winding-rule": [{ api: "VectorLikeMixin.vectorPaths" }],
  "hyperlink-null-check": [{ api: "BaseNonResizableTextMixin.getRangeHyperlink" }],
  "get-instances-outside-document": [{ api: "ComponentNode.getInstancesAsync" }],
  "reset-slot-removed-child": [{ api: "SlotNode.resetSlot" }],
};
