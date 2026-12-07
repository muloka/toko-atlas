# Guide links: design

Short design, approved approach. Louis picked option (b) from the "Figma web docs" discussion, then (2) and A below.

## Why

The typings carry each member's reference text, which Atlas already serves. What they don't carry is Figma's guide pages (`developers.figma.com/docs/plugins/<guide>`), where concept questions get answered: working with variables, accessing the document under dynamic-page, working with text, creating UI. Agents should be pointed at the right guide from the member they're looking at, especially in `search`, which shows only a one-line summary today.

## Goals

- `lookup` and `search` (CLI, `--json`, MCP) show guide links under a member: the guides its typings doc links, plus the guides a hand-kept table assigns.
- Members the typings miss get their guide: all of `VariablesAPI`, `loadAllPagesAsync`, the text mixins, and so on.

## Non-goals

- No guide text in Atlas, no fetching or scraping of developers.figma.com. Links only (the docs' license is unchecked; links need none).
- No change to search ranking. Stage 2 may use `guides` as a signal later; that's its decision.
- No check that guide URLs are live. Tests run offline.

## Anti-goals

- A member drowning in links. At most 3 guides per member.
- Guides on unrelated members because a table pattern is too broad.

## Approaches

- **(1) Typings links only.** Mechanical, nothing to keep up, but only 36 members link a guide, and it misses `setBoundVariableForPaint`, `getVariableByIdAsync`, `loadAllPagesAsync` and most text members. Not picked.
- **(2) Typings links plus a hand-kept table.** Picked by Louis.

How it's built:

- **A. Resolved at build time** into `data/api-index.json`, a `guides` field on each declaration. One source for every output; stage 2 ranking could read it, since the search index is built at the same time. Picked by Louis.
- **B. Worked out at run time**, like `warningsFor` with `API_MAP`. No index change, but ranking couldn't use it without moving it into the build later. Not picked.

## Design

- **`src/guide-map.ts`** (new): `GUIDE_MAP: Record<string, string[]>`, guide slug → patterns. A pattern is either a declaration key (`PluginAPI.loadAllPagesAsync`) or a declaring type name (`VariablesAPI`), which matches every declaration keyed `VariablesAPI.*`. Declarations are keyed by the type that declares them, so a type pattern means "members declared there", not inherited ones. Starting table (my call, adjustable):
  - `working-with-variables`: `VariablesAPI`, `Variable`, `VariableCollection`
  - `accessing-document`: `PluginAPI.loadAllPagesAsync`, `PluginAPI.getNodeByIdAsync`, `PluginAPI.setCurrentPageAsync`, `PageNode.loadAsync`
  - `working-with-text`: `BaseNonResizableTextMixin`, `NonResizableTextMixin`, `TextNode`, `PluginAPI.listAvailableFontsAsync`
  - `creating-ui`: `UIAPI`, `PluginAPI.showUI`, `PluginAPI.ui`
  - `working-with-component-properties`: `ComponentPropertiesMixin`
  - `working-with-images`: `PluginAPI.createImageAsync`, `PluginAPI.getImageByHash`
  - `requiring-payment`: `PaymentsAPI`, `PluginAPI.payments`
  - `codegen-plugins`: `CodegenAPI`, `PluginAPI.codegen`
  - `textreview-plugins`: `TextReviewAPI`, `PluginAPI.textreview`
  - `plugin-parameters`: `ParametersAPI`
- **`scripts/build-index.ts`**: for each declaration, collect guide slugs from links to `https://developers.figma.com/docs/plugins/<slug>` in its doc and overload docs (not `/api/` pages; anchors and trailing slashes dropped), then append table matches. Dedupe, typings links first, cap at 3. Write `guides?: string[]` (slugs) on `Decl`; omit when empty.
- **URLs**: a `guideUrl(slug)` helper builds `https://developers.figma.com/docs/plugins/<slug>`.
- **`lookup` output**: a `  Guides:` block after the doc and before `Field notes:`, one `  - <url>` per guide. The inline links in the doc text stay as they are.
- **`search` output**: one `  - guide: <url>` line per guide after the field-notes lines. `SearchResult` gets `guides: string[]` (URLs) for `--json`.
- **Tests**: every `GUIDE_MAP` pattern names an existing declaration or declaring type (like `test/api-map.test.ts`); the index has `working-with-variables` on `VariablesAPI.setBoundVariableForPaint` (table) and on `SceneNodeMixin.setBoundVariable` (typings link); no declaration has more than 3; format tests for both outputs.
- **README**: a sentence in the `lookup`/`search` description; the search example gains a guide line.

## Left to the builder

- Exact wording of the table's starting entries can be trimmed if a pattern turns out too broad (check member counts per guide after the build).
- Whether `lookup` on a type name (`lookup VariablesAPI`) also shows the guide. Nice to have, skip if it complicates `TypeInfo`.
