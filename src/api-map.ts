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
};
