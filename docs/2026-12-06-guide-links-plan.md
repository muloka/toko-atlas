# Guide Links Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `lookup` and `search` show links to Figma's guide pages under each member: the guides its typings doc links, plus those a hand-kept table assigns.

**Architecture:** A new `src/guide-map.ts` holds the table and pure helpers. `scripts/build-index.ts` resolves each declaration's guides once and stores the slugs as `Decl.guides` in `data/api-index.json`. `src/format.ts` and `describeHits` in `src/search.ts` turn slugs into URLs for the text and JSON outputs; CLI and MCP share that code.

**Tech Stack:** TypeScript (Node 22+, `node:test`), ts-morph for the build, MiniSearch (untouched).

**Spec:** `docs/2026-12-06-guide-links-design.md`

## Global Constraints

- Links only: no guide text, no fetching developers.figma.com, at build or run time.
- Guide URL form: `https://developers.figma.com/docs/plugins/<slug>`. Links under `/docs/plugins/api/` are reference pages, never guides.
- At most 3 guides per declaration; typings links first, then table matches, deduplicated.
- No change to search ranking or to `src/search-options.ts`.
- Version control is jj: commit with `jj describe -m "<msg>" && jj new`. Messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Test runs of the CLI use `env -u TOKO_ATLAS_LOG` so the usage log stays clean.

## Review Focus

1. A type pattern matches the declaring type exactly: `TextNode` must not tag a `TextNodeX.*` owner, and `Variable` must not match by prefix. (Task 1 test.)
2. The same guide linked as `working-with-component-properties` and `working-with-component-properties/`, or with a `#anchor`, yields one slug. (Task 1 test.)
3. A reference link (`/docs/plugins/api/node-properties`) is not a guide. (Task 1 test.)
4. A member with 4+ candidate guides keeps the first 3, typings links first. (Task 1 test.)
5. A member with no guides prints no `Guides:` block and has no `guides` key in JSON. (Task 3 test.)
6. Several results sharing a guide: text prints it once, under the first; JSON keeps it on every hit, as for field notes (0.5.1). (Task 3 test.)

---

### Task 1: Guide table and helpers

**Files:**
- Create: `src/guide-map.ts`
- Test: `test/guide-map.test.ts`

**Interfaces:**
- Produces:
  - `GUIDE_MAP: Record<string, string[]>`: slug → patterns (a declaration key `Owner.member`, or a declaring type name).
  - `guideUrl(slug: string): string`
  - `guideSlugsInDoc(text: string): string[]`: slugs in order of first appearance, deduplicated, anchors/trailing slash dropped, `/api/` links skipped.
  - `resolveGuides(key: string, decl: Pick<Decl, "doc" | "signatures">): string[]`: `guideSlugsInDoc` over `decl.doc` and every `signatures[i].doc`, then `GUIDE_MAP` matches (pattern `=== key`, or pattern `=== key.split(".")[0]`), deduplicated, sliced to 3.
  - `MAX_GUIDES = 3`

- [ ] **Step 1: Write the failing tests** in `test/guide-map.test.ts`:

```ts
test("guideUrl builds the developers.figma.com page", () => {
  assert.equal(guideUrl("working-with-text"), "https://developers.figma.com/docs/plugins/working-with-text");
});

test("guideSlugsInDoc finds guides, not reference pages, once each", () => {
  const doc = "See [a](https://developers.figma.com/docs/plugins/working-with-component-properties/) and " +
    "[b](https://developers.figma.com/docs/plugins/working-with-component-properties#x), " +
    "[c](https://developers.figma.com/docs/plugins/api/node-properties), " +
    "[d](https://developers.figma.com/docs/plugins/manifest).";
  assert.deepEqual(guideSlugsInDoc(doc), ["working-with-component-properties", "manifest"]);
});

test("resolveGuides matches the declaring type exactly", () => {
  const empty = { doc: "", signatures: [] };
  assert.deepEqual(resolveGuides("VariablesAPI.getVariableByIdAsync", empty), ["working-with-variables"]);
  assert.deepEqual(resolveGuides("PluginAPI.loadAllPagesAsync", empty), ["accessing-document"]);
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm run build:ts`
Expected: compile error, `../src/guide-map.ts` not found.

- [ ] **Step 3: Implement `src/guide-map.ts`**

`GUIDE_MAP` is the starting table from the spec's Design section, verbatim. Header comment in the style of `src/api-map.ts`: what the table is, that `test/guide-map.test.ts` checks every name. Import `Decl` as a type from `./index/types.ts`. The slug regex: `https://developers\.figma\.com/docs/plugins/(?!api/)([a-z0-9-]+)`.

- [ ] **Step 4: Run to verify it passes**

Run: `npm run build:ts && node --test dist/test/guide-map.test.js`
Expected: all pass.

- [ ] **Step 5: Commit**

`jj describe -m "feat: guide table and helpers for guide links" && jj new`

---

### Task 2: Guides in the index

**Files:**
- Modify: `src/index/types.ts` (`Decl`)
- Modify: `scripts/build-index.ts` (`addDecl`)
- Test: `test/index-build.test.ts`

**Interfaces:**
- Consumes: `resolveGuides` from Task 1.
- Produces: `Decl.guides?: string[]`: slugs, omitted when empty. Doc comment: "Guide page slugs, typings links first, then GUIDE_MAP matches; at most 3."

- [ ] **Step 1: Write the failing tests** in `test/index-build.test.ts`:

```ts
test("decls carry guides from typings links and from GUIDE_MAP", () => {
  const { decls } = loadIndex();
  assert.deepEqual(decls["SceneNodeMixin.setBoundVariable"]!.guides, ["working-with-variables"]);
  assert.ok(decls["VariablesAPI.setBoundVariableForPaint"]!.guides?.includes("working-with-variables"));
  assert.ok(decls["PluginAPI.loadAllPagesAsync"]!.guides?.includes("accessing-document"));
  assert.ok(decls["BaseNonResizableTextMixin.setRangeFontName"]!.guides?.includes("working-with-text"));
  assert.equal(decls["PluginAPI.createRectangle"]!.guides, undefined);
});

test("no decl has more than 3 guides", () => {
  for (const [k, d] of Object.entries(loadIndex().decls)) assert.ok((d.guides?.length ?? 0) <= 3, k);
});
```

If the first assertion fails because `setBoundVariable` legitimately gets a second guide, change it to `includes` and note why in the commit message.

- [ ] **Step 2: Run to verify it fails**

Run: `npm run build:ts && npm run build:data && node --test dist/test/index-build.test.js`
Expected: FAIL, `guides` undefined.

- [ ] **Step 3: Add `guides` to `Decl`; in `addDecl`, after the other flags, `const guides = resolveGuides(key, entry); if (guides.length) entry.guides = guides;`**

- [ ] **Step 4: Run to verify it passes**, same command. Expected: PASS. Then print member counts per guide to check the table isn't too broad:

```bash
node -e 'const d=require("./data/api-index.json").decls;const c={};for(const v of Object.values(d))for(const g of v.guides??[])c[g]=(c[g]??0)+1;console.log(c)'
```

Expected: every guide in the table appears; none above ~100. Report the counts in the task summary.

- [ ] **Step 5: Commit**

`jj describe -m "feat: guide links in the API index" && jj new`

---

### Task 3: Guides in lookup and search output, README

**Files:**
- Modify: `src/format.ts` (`formatLookup` member case, `formatSearch`)
- Modify: `src/search.ts` (`SearchResult`, `describeHits`)
- Modify: `README.md`
- Modify: `src/mcp.ts` (`atlas_lookup` and `atlas_search` descriptions only)
- Test: `test/format.test.ts`

**Interfaces:**
- Consumes: `Decl.guides` (Task 2), `guideUrl` (Task 1).
- Produces: `SearchResult.guides: string[]` (full URLs, `[]` when none).

- [ ] **Step 1: Write the failing tests** in `test/format.test.ts`:

```ts
test("formatLookup lists guides before field notes", () => {
  const index = loadIndex();
  const text = formatLookup(lookup(index, "SceneNodeMixin.setBoundVariable"), index);
  const g = text.indexOf("  Guides:\n  - https://developers.figma.com/docs/plugins/working-with-variables");
  assert.ok(g > 0, text);
  assert.ok(g < text.indexOf("  Field notes:"));
});

test("formatLookup prints no Guides block for a member without guides", () => {
  const index = loadIndex();
  assert.ok(!formatLookup(lookup(index, "PluginAPI.createRectangle"), index).includes("Guides:"));
});

test("search results carry guide URLs, printed after field notes", () => {
  const [res] = describeHits(loadIndex(), [{ key: "SceneNodeMixin.setBoundVariable", score: 1 }]);
  assert.deepEqual(res!.guides, ["https://developers.figma.com/docs/plugins/working-with-variables"]);
  const lines = formatSearch("q", [res!]).split("\n");
  assert.equal(lines.at(-1), "  - guide: https://developers.figma.com/docs/plugins/working-with-variables");
});

test("formatSearch prints a guide once per answer, under the first result that links it", () => {
  const url = "https://developers.figma.com/docs/plugins/working-with-variables";
  const hits = describeHits(loadIndex(), [
    { key: "SceneNodeMixin.setBoundVariable", score: 2 },
    { key: "VariablesAPI.setBoundVariableForPaint", score: 1 },
  ]);
  assert.ok(hits.every((h) => h.guides.includes(url))); // JSON keeps the full list on every hit
  const text = formatSearch("q", hits);
  assert.equal(text.split(`- guide: ${url}`).length - 1, 1, text);
});
```

`lookup(index: ApiIndex, query: string): LookupResult` is in `src/lookup.ts`.

- [ ] **Step 2: Run to verify it fails**

Run: `npm run build:ts && node --test dist/test/format.test.js`
Expected: FAIL on the four new tests.

- [ ] **Step 3: Implement**
  - `formatLookup` member case: after the doc line, `["  Guides:", ...guides.map((s) => \`  - ${guideUrl(s)}\`)]` when `r.decl.guides?.length`, then `formatNotes`.
  - `describeHits`: `guides: (decl.guides ?? []).map(guideUrl)`.
  - `formatSearch`: guide lines `  - guide: <url>` after the field-notes lines, each guide once per answer, under the first result that has it. Reuse the existing `shown` set of URLs (note and guide URLs never collide) and its comment's rule.

- [ ] **Step 4: Run the whole suite**

Run: `npm test`
Expected: all pass (existing `formatSearch` line-index assertions still hold, since guide lines come last).

Then by hand: `env -u TOKO_ATLAS_LOG node dist/src/cli.js search bind a variable to a fill color` shows `- guide:` lines; `env -u TOKO_ATLAS_LOG node dist/src/cli.js lookup figma.variables.setBoundVariableForPaint --json` has `"guides"`.

- [ ] **Step 5: README and MCP tool descriptions**
  - In the commands table, `lookup`'s "Does" cell: "…with linked field-notes entries and Figma guide pages".
  - In the paragraph under the `check` labels that starts "`search` puts warnings under a result…", after "Linked field-notes entries follow, each printed once per answer.": add "Then links to Figma's guide pages on developers.figma.com, from the typings and from a table Atlas keeps (`src/guide-map.ts`), also once per answer."
  - Re-run the search example and paste its real output into the README block, trimmed with `…` as now.
  - MCP tool descriptions in `src/mcp.ts`: `atlas_lookup` "…and field-notes entries on runtime gotchas" becomes "…field-notes entries on runtime gotchas, and links to Figma's guide pages"; `atlas_search` "with warnings from the field notes" becomes "with warnings from the field notes and links to Figma's guide pages". Leave the server `instructions` as they are. If `test/mcp.test.ts` asserts on description text, update it to match.

- [ ] **Step 6: Commit**

`jj describe -m "feat: lookup and search show Figma guide links" && jj new`
