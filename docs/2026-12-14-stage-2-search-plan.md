# Stage 2 Implementation Plan: search the field notes

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `search` returns field-notes entries and Plugin API types as results, alongside API members, in one list sorted by score. The question's camelCase names are split, the evaluation becomes tests with pass bars, and the result is released as 0.9.0.

**Architecture:** `src/search-options.ts` builds the records for all three kinds, in the order and with the fields the reference prototype uses, and the build prebuilds them into `data/search-index.json` as today. `search()` runs one query, keeps the 5 best members or types and the 2 best entries, and sorts them together by score. `describeHits()` describes each kind, and `formatSearch()` prints them, never printing an entry twice. `tools.ts`, `usage-log.ts` and `mcp.ts`'s wiring don't change.

**Tech Stack:** TypeScript 7.0.2, Node's test runner, MiniSearch 7.2.0.

**Spec:** [`docs/2026-12-14-stage-2-search-design.md`](2026-12-14-stage-2-search-design.md), approved by Louis on 2026-12-14. The reference prototype [`docs/2026-12-14-stage-2-search-prototype.mjs`](2026-12-14-stage-2-search-prototype.mjs) is the recipe for the records, and its numbers are the pass bars.

## Global Constraints

- **Node** `>=22`; CI runs Node 22 and 26. `tsconfig.json` doesn't change, and imports use `.ts` extensions.
- **Tests** use `node:test` and `node:assert/strict` and run from `dist/`. Always run them as `env -u TOKO_ATLAS_LOG …`, because Louis's shell sets the variable to their real usage log. One file: `npm run build:ts && env -u TOKO_ATLAS_LOG node --test dist/test/<name>.test.js`. All: `env -u TOKO_ATLAS_LOG npm test`.
- **`data/` is generated and not committed.** After any change to `src/search-options.ts`, run `npm run build:ts && npm run build:data` before testing, or the prebuilt index is stale.
- **No new dependency.** `minisearch` stays at exactly `7.2.0`.
- **The prototype is the recipe.** The build's numbers must equal the prototype's exactly. If they don't, find the difference; never move a bar to make a ranking change pass.
- **`lookup` and `check` never load the search index**, as today.
- **The usage log never records code or file paths**, the existing rule. Entry ids are field-notes paths, which are fine.
- **Don't touch `vendor/field-notes`.** No real Figma file keys or node IDs in tests.
- **Commits:** one jj change per task. Run `jj describe -m "<message>"`, then `jj new`, and don't push. Every message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Pushing, tagging, publishing and commenting on #6 happen only in Task 4, and only with Louis's OK.

## Review Focus

1. **A question of only stop words or punctuation** ("how do I", "?") finds nothing: the answer is `Nothing matches "how do I".` with exit code 0, not a crash or an empty line. Tests in Task 2.
2. **A full dotted name** (`PageNode.loadAsync`, `figma.variables.getVariableByIdAsync`) puts that member first among API results. Test in Task 2.
3. **A question only an entry answers well** ("hot reload") opens with that entry's line, with no member first. Test in Task 2.
4. **A `--json` consumer** gets a `kind` on every result. Entries have exactly `key`, `kind`, `score`, `title` and `url`, and no `summary`. Test in Task 2.
5. **A field-notes bump that renames an entry** makes a question's answer key point at nothing. The eval test fails naming that key and question, instead of quietly counting a miss. Test in Task 3.

---

## File structure

```
src/notes.ts           + entryKey()
src/search.ts          SearchHit gains kind; SearchResult becomes ApiResult | EntryResult; + typeSummary(), searchWith(), SearchLimits
src/format.ts          + searchAnswer(), AnswerBlock; formatSearch prints three kinds, "Nothing matches"
src/search-options.ts  words exported; SearchRecord, SEARCH_OPTIONS and searchRecords cover three kinds
scripts/build-index.ts summary line counts each kind
src/cli.ts, src/mcp.ts, README.md, package.json, package-lock.json   Task 4 (wording, 0.9.0)
test/search.test.ts, test/format.test.ts, test/cli.test.ts, test/mcp.test.ts   extended
test/search-eval.test.ts   new (Task 3)
test/data/search-questions.json   moved from docs/ (Task 3)
```

---

### Task 1: Results of three kinds, and how they print

`search()` still returns only members after this task. Describing and printing types and entries is tested with hits made by hand.

**Files:**
- Modify: `src/notes.ts`, `src/search.ts`, `src/format.ts`
- Test: `test/search.test.ts`, `test/format.test.ts`, `test/cli.test.ts`

**Interfaces:**
- Produces, in `src/notes.ts`: `entryKey(ref: { note: string; entry: string }): string`, which returns `` `${ref.note}#${ref.entry}` ``.
- Produces, in `src/search.ts`:
  - `type ResultKind = "member" | "type" | "entry"`;
  - `interface SearchHit { key: string; kind: ResultKind; score: number }`;
  - `interface ResultNote { title: string; url: string; on?: string[] }`, today's note shape, named;
  - `interface ApiResult extends SearchHit { kind: "member" | "type"; summary: string; warnings: string[]; notes: ResultNote[]; guides: string[] }`;
  - `interface EntryResult extends SearchHit { kind: "entry"; title: string; url: string }`;
  - `type SearchResult = ApiResult | EntryResult`;
  - `typeSummary(name: string, info: TypeInfo): string`;
  - `describeHits(index: ApiIndex, hits: SearchHit[]): SearchResult[]`, the same signature, now for all three kinds.
- Produces, in `src/format.ts`:
  - `interface AnswerBlock { result: SearchResult; notes: ResultNote[]; guides: string[] }`;
  - `searchAnswer(results: SearchResult[]): AnswerBlock[]`, what the answer prints under each result. Task 3 uses it to count "seen".
- A member's JSON is today's plus `kind`.

- [ ] **Step 0: Set up a jj workspace of its own**

  From the main checkout: `jj workspace add <dir> --name stage2 -r <the "docs: stage 2 plan" change>`, where `<dir>` is outside the repo, such as the session's scratchpad. In `<dir>`, run `npm ci` and `npm run build`; the build clones field-notes v5.20.4 and builds `data/`. Then `env -u TOKO_ATLAS_LOG npm test` passes. All later steps run in `<dir>`.

- [ ] **Step 1: Write the failing tests**

  Every existing `describeHits` call in `test/search.test.ts` and `test/format.test.ts` gains `kind: "member"` on its hits. Then add:

  ```ts
  // test/search.test.ts
  test("describeHits describes a type: its summary and linked entries, with empty warnings and guides", () => {
    const [t] = describeHits(index, [{ key: "VariableComposedColor", kind: "type", score: 1 }]);
    assert.ok(t?.kind === "type");
    assert.ok(t.summary.startsWith("An authored color value"), t.summary);
    assert.deepEqual([t.warnings, t.guides], [[], []]);
    assert.deepEqual(t.notes.map((n) => n.title), [
      "A composed colour's opacity applies only when its colour is fully opaque",
      "A bound paint takes its variable's alpha, and an opacity assigned afterwards lasts only until the colour changes",
    ]);
  });

  test("typeSummary uses the doc, then a type alias's definition, then 'interface' and the name", () => {
    const slot = typeSummary("SlotSettings", index.types["SlotSettings"]!);
    assert.ok(slot.startsWith("{ stretchChildOnInsert?: boolean") && slot.length <= 100 && slot.endsWith("…"), slot);
    assert.equal(typeSummary("TableCellNode", index.types["TableCellNode"]!), "interface TableCellNode");
  });

  test("describeHits describes an entry by its title, without backticks, and its link", () => {
    const note = "notes/variables-and-tokens.md";
    const entry = "binding-strokeweight-binds-the-four-sides-and-setboundvariablestrokeweight-null-doesnt-unbind-them";
    const key = entryKey({ note, entry });
    assert.deepEqual(describeHits(index, [{ key, kind: "entry", score: 1 }]), [{
      key, kind: "entry", score: 1,
      title: "Binding strokeWeight binds the four sides, and setBoundVariable('strokeWeight', null) doesn't unbind them",
      url: noteUrl(note, entry),
    }]);
  });
  ```

  ```ts
  // test/format.test.ts
  const paintNote = "notes/variables-and-tokens.md";
  const paintEntry = "paint-variable-bindings-cannot-use-nodesetboundvariablefills-variable";
  const paintKey = `${paintNote}#${paintEntry}`;
  const paintLine = `field notes: Paint variable bindings cannot use node.setBoundVariable('fills', variable): ${noteUrl(paintNote, paintEntry)}`;

  test("formatSearch prints an entry result as one line, and never again under a member, whichever ranks first", () => {
    for (const [entryScore, memberScore] of [[2, 1], [1, 2]]) {
      const hits = [
        { key: paintKey, kind: "entry" as const, score: entryScore },
        { key: "SceneNodeMixin.setBoundVariable", kind: "member" as const, score: memberScore },
      ].sort((a, b) => b.score - a.score);
      const text = formatSearch("q", describeHits(loadIndex(), hits));
      assert.equal(text.split(paintKey).length - 1, 1, text);
      assert.ok(text.split("\n").includes(paintLine), text);
    }
  });

  test("formatSearch prints a type like a member", () => {
    const lines = formatSearch("q", describeHits(loadIndex(), [{ key: "VariableComposedColor", kind: "type", score: 1 }])).split("\n");
    assert.ok(lines[0]!.startsWith("VariableComposedColor  An authored color value"), lines[0]);
    assert.ok(lines[1]!.startsWith("  - field notes: A composed colour's opacity"), lines[1]);
  });
  ```

  In the existing test "formatSearch puts warnings and notes under each result, and says when nothing matched", the expected text becomes `'Nothing matches "zzqxv".'`, and in `test/cli.test.ts` the `none.stdout` expectation becomes `'Nothing matches "zzqxv".\n'`.

- [ ] **Step 2: Run the tests and see them fail**

  Run: `npm run build:ts && env -u TOKO_ATLAS_LOG node --test dist/test/search.test.js dist/test/format.test.js dist/test/cli.test.js`
  Expected: type errors on the new `kind` field, or FAIL on the new tests and the "Nothing matches" expectations.

- [ ] **Step 3: Implement `entryKey` in `src/notes.ts`, and `typeSummary` and `describeHits` in `src/search.ts`**

  - **`typeSummary`:** the first doc line, chosen by the same rules as `summaryLine` (skip blank, `Note:` and `@` lines). Without one, a type alias's `definition`; without that, `interface <name>`. At most 100 characters, cut with "…" as `summaryLine` does. Factor out the line choice and the cut so both functions share them.
  - **`describeHits`:**
    - **Member:** as today, plus `kind`.
    - **Type:** `summary: typeSummary(...)`, `warnings: []`, `notes` from `notesFor(index, index.types[key])` in today's note shape, `guides: []`.
    - **Entry:** the `index.notes` entry whose `entryKey` is the hit's key; `title` with backticks removed, as today's notes are; `url: noteUrl(note, entry)`.
  - **`search()`:** each hit gets `kind: "member"`; nothing else changes yet.

- [ ] **Step 4: Implement `searchAnswer` and the new `formatSearch` in `src/format.ts`**

  - **`searchAnswer`:** first, mark the URL of every entry result as already shown. Then, for each result in order:
    - **Member or type:** its notes and guides not shown yet; mark them shown.
    - **Entry:** empty notes and guides.
  - **`formatSearch`:**
    - **No results:** `` `Nothing matches "${question}".` ``.
    - **Entry block:** `` `field notes: ${title}: ${url}` `` with no indent.
    - **Member or type block:** as today: `key  summary` (or the key alone when the summary is empty), `  ! ` warnings, `  - field notes` lines, `  - guide:` lines.

- [ ] **Step 5: Run the tests and see them pass**

  Run: `npm run build:ts && env -u TOKO_ATLAS_LOG npm test`
  Expected: PASS, everything.

- [ ] **Step 6: Commit**

  `jj describe -m "feat: search results of three kinds: members, types and field-notes entries"`, with a body listing the new interfaces and that `search()` still returns only members. Then `jj new`.

---

### Task 2: Index all three kinds and rank them in one list

**Files:**
- Modify: `src/search-options.ts`, `src/search.ts`, `scripts/build-index.ts`
- Test: `test/search.test.ts`, `test/cli.test.ts`

**Interfaces:**
- Consumes: `entryKey` (Task 1); `SearchHit`, `ResultKind` (Task 1).
- Produces, in `src/search-options.ts`:
  - `export const words`, unchanged;
  - `interface SearchRecord { id: string; kind: ResultKind; deprecated: boolean; member?: string; owner?: string; doc?: string; title?: string; apis?: string; body?: string }`;
  - `SEARCH_OPTIONS` with fields `["member", "owner", "doc", "title", "apis", "body"]`, `storeFields: ["deprecated", "kind"]`, and boosts `member 4, owner 1.5, doc 1, title 3, apis 1.5, body 1`. `processTerm`, `prefix: true` and `fuzzy: 0.2` are unchanged;
  - `searchRecords(index: ApiIndex): SearchRecord[]`: members, then types, then entries.
- Produces, in `src/search.ts`:
  - `interface SearchLimits { api?: number; entries?: number }`, defaults 5 and 2;
  - `searchWith(engine: MiniSearch<SearchRecord>, question: string, limits?: SearchLimits): SearchHit[]`;
  - `search(question: string, limits?: SearchLimits): SearchHit[]`, which is `searchWith` on the prebuilt index.

- [ ] **Step 1: Write the failing tests**

  ```ts
  // test/search.test.ts
  test("searchRecords adds members, then types, then entries, as the prototype does", () => {
    const recs = searchRecords(index);
    const m = Object.keys(index.decls).length;
    const t = Object.keys(index.types).length;
    assert.equal(recs.length, m + t + index.notes.length);
    assert.ok(recs.slice(0, m).every((r) => r.kind === "member"));
    assert.ok(recs.slice(m, m + t).every((r) => r.kind === "type"));
    assert.ok(recs.slice(m + t).every((r) => r.kind === "entry"));
    assert.equal(recs[m]!.id, Object.keys(index.types)[0]);
    assert.equal(recs[m + t]!.id, entryKey(index.notes[0]!));
  });

  test("record fields: a type's empty owner and doc are present; an entry has no member fields", () => {
    const recs = searchRecords(index);
    const slot = recs.find((r) => r.id === "SlotSettings")!;
    assert.equal(slot.owner, "");
    assert.equal(slot.doc, "");
    const entry = recs.find((r) => r.id.endsWith("#binding-strokeweight-binds-the-four-sides-and-setboundvariablestrokeweight-null-doesnt-unbind-them"))!;
    assert.equal(entry.title, "Binding stroke Weight binds the four sides, and set Bound Variable('stroke Weight', null) doesn't unbind them");
    assert.ok(!("member" in entry) && !("owner" in entry) && !("doc" in entry));
    assert.ok(entry.apis!.includes("Scene Node Mixin set Bound Variable"), entry.apis);
    assert.ok(!entry.body!.includes("Live-probed") && !entry.body!.includes("**APIs:**"));
  });

  test("search keeps the 5 best API results and the 2 best entries, sorted by score", () => {
    const hits = search("load a font");
    assert.equal(hits.length, 7);
    assert.equal(hits.filter((h) => h.kind === "entry").length, 2);
    assert.equal(hits[0]!.key, "PluginAPI.loadFontAsync");
    hits.slice(1).forEach((h, i) => assert.ok(h.score <= hits[i]!.score));
  });

  test("a bare camelCase name, or a dotted one, finds its member first among API results", () => {
    const firstApi = (q: string) => search(q).find((h) => h.kind !== "entry")!.key;
    assert.equal(firstApi("getInstancesAsync"), "ComponentNode.getInstancesAsync");
    assert.equal(firstApi("PageNode.loadAsync"), "PageNode.loadAsync");
    assert.equal(firstApi("figma.variables.getVariableByIdAsync"), "VariablesAPI.getVariableByIdAsync");
  });

  test("a question of only stop words or punctuation finds nothing", () => {
    assert.deepEqual(search("how do I"), []);
    assert.deepEqual(search("?"), []);
  });
  ```

  Change three existing tests:
  - **The spike 00 test** ranks over `search(question).filter((h) => h.kind !== "entry")`.
  - **"Drops deprecated members and honours the limit"** calls `search("get node by id", { api: 10, entries: 0 })`, expects 10 hits, none deprecated and none an entry.
  - **"The prebuilt index answers like a fresh one"** builds `fresh` from `searchRecords(loadIndex())` and compares `search(q)` with `searchWith(fresh, q)` for every question in `CASES` plus "hot reload": the same keys and kinds, and scores equal to 1e-9.

  ```ts
  // test/cli.test.ts
  test("search: an entry can come first, and --json gives an entry exactly key, kind, score, title and url", () => {
    const key = "notes/sandbox-and-loader.md#development-plugins-re-read-manifestjson-and-their-files-on-every-run-an-open-one-restarts-only-with-hot-reload";
    assert.ok(run(["search", "hot", "reload"]).stdout.startsWith("field notes: Development plugins re-read manifest.json"));
    const [first] = JSON.parse(run(["search", "--json", "hot", "reload"]).stdout);
    assert.equal(first.key, key);
    assert.deepEqual(Object.keys(first).sort(), ["key", "kind", "score", "title", "url"]);
  });

  test("search on only stop words says nothing matches and exits 0", () => {
    const r = run(["search", "how", "do", "I"]);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, 'Nothing matches "how do I".\n');
  });
  ```

  Change two existing CLI tests:
  - **The `with TOKO_ATLAS_LOG, search logs …` test** expects `entry.results.length === 7` and `entry.results.some((k: string) => k.startsWith("notes/"))`.
  - **"search shows warnings, and --json gives summaries and warnings"** and **"search --json gives guide URLs on every hit"** check `summary`, `warnings`, `notes` and `guides` only on hits whose `kind` isn't `"entry"`.

- [ ] **Step 2: Run the tests and see them fail**

  Run: `npm run build:ts && env -u TOKO_ATLAS_LOG node --test dist/test/search.test.js dist/test/cli.test.js`
  Expected: FAIL. `searchRecords` returns only members, `searchWith` doesn't exist, and "getInstancesAsync" finds nothing.

- [ ] **Step 3: Implement the records and options in `src/search-options.ts`**

  Copy the record expressions exactly from the prototype's `members`, `types` and `entries` arrays and its `clean` helper. Then remove its `kind: "member"` spread, since `searchRecords` now sets kind itself. Keep its order and its `""`-versus-missing fields. The design's "The prototype is the recipe" section says why each detail matters.

- [ ] **Step 4: Implement `searchWith` and `search` in `src/search.ts`**

  - **`searchWith`:**
    1. Run `engine.search(words(question))` and drop deprecated hits.
    2. Take the first `api` hits whose kind isn't `"entry"` and the first `entries` hits that are entries.
    3. Join them, API hits first, and sort by score, highest first, with a stable sort.
    4. Map each to `{ key, kind, score }`.
  - **`search`:** keeps today's lazy `MiniSearch.loadJSON`.

- [ ] **Step 5: Count each kind in the build's summary line**

  In `scripts/build-index.ts`, the line that reports `data/search-index.json` also gives the number of member, type and entry records.

- [ ] **Step 6: Rebuild the data, run everything, and check against the prototype**

  1. Run `npm run build:ts && npm run build:data && env -u TOKO_ATLAS_LOG npm test`. Expected: PASS. The build line says 1255 members, 391 types and 115 entries, and about 608 KB.
  2. Run `env -u TOKO_ATLAS_LOG node docs/2026-12-14-stage-2-search-prototype.mjs`. Expected: the design's numbers (real 10/13 and 12/13; behaviour 62/115 and 103/115; API 20/30).

- [ ] **Step 7: Measure**

  Run `ls -l data/search-index.json`, and time 10 runs of `env -u TOKO_ATLAS_LOG node dist/src/cli.js search load a font`, taking the median. Expected: about 608 KB, and a few ms more than the 83 ms measured before on the same machine; the design measured about +6 ms of load. Put both numbers in the commit message.

- [ ] **Step 8: Commit**

  `jj describe -m "feat: search ranks field-notes entries and types with API members, by score"`, with a body:
  - the record recipe and the limits (5 members or types, 2 entries);
  - the camelCase split;
  - the measured size and time;
  - that it closes part 5 of #6.

  Then `jj new`.

---

### Task 3: The question sets as tests, with pass bars

**Files:**
- Move: `docs/2026-12-14-stage-2-search-questions.json` → `test/data/search-questions.json`
- Modify: `docs/2026-12-14-stage-2-search-prototype.mjs` (the questions path), `docs/2026-12-14-stage-2-search-design.md` (the two links to the questions file)
- Create: `test/search-eval.test.ts`

**Interfaces:**
- Consumes: `search`, `describeHits` (Tasks 1 and 2); `searchAnswer` (Task 1); `entryKey`, `noteUrl` from `src/notes.ts`.
- The questions file's shape: `{ real, heldoutEntries, heldoutApi, repoTests }`. Each is a list of `{ question, right }`, where `right` holds `Owner.member`, type names or `note#entry` keys.

- [ ] **Step 1: Move the questions file and point the prototype and the design at it**

  Use `mv` (jj records the move). In the prototype, the file is read from `test/data/search-questions.json` relative to the repo root. In the design doc, both links to the questions file point at the new path.

- [ ] **Step 2: Write `test/search-eval.test.ts`**

  - **Answer keys:** `keyByUrl` maps `noteUrl(n.note, n.entry)` to `entryKey(n)` for every entry in `index.notes`.
  - **`read(question)`:** the keys of what the answer prints, in order. For each block of `searchAnswer(describeHits(index, search(question)))`: `block.result.key`, then `keyByUrl.get(n.url)` for each of `block.notes`.
  - **Right first:** `read(q)[0]` is in `right`.
  - **Seen:** any key of `read(q)` is in `right`.
  - **In results:** any `search(q)` key is in `right`.

  Tests:
  - `"every answer key in the question sets exists in the index"`: each `right` key is in `index.decls`, `index.types` or an `entryKey` of `index.notes`. The failure message names the key and its question.
  - `"real questions: right first at least 10 of 13, seen at least 12 of 13"`.
  - `"behaviour questions: right first at least 62 of 115, seen at least 103 of 115"`.
  - `"API questions: the right answer in the results at least 20 of 30"`.
  - Every bar asserts with `>=`, puts the actual count in its message, and reports it with `t.diagnostic`, so a passing run shows the counts too.
  - A comment above the bars: they are the prototype's numbers from 2026-12-14. When a field-notes bump lowers one, look at which questions changed before lowering it, and say why in the commit message. Never lower a bar to make a ranking change pass.
  - **#6 part 3, checked against API results** (`search(q).filter((h) => h.kind !== "entry")`):
    - `test("#6: get a variable by id has VariablesAPI.getVariableByIdAsync in the top 5", …)`.
    - `test("#6: create a component set from variants keeps PluginAPI.combineAsVariants first", …)`.
    - `test.todo` for:
      - "#6: bind a variable to a fill color: VariablesAPI.setBoundVariableForPaint above SceneNodeMixin.setBoundVariable";
      - "#6: bind a color variable to a drop shadow: VariablesAPI.setBoundVariableForEffect in the top 5";
      - "#6: clear a variable binding on text: BaseNonResizableTextMixin.setRangeBoundVariable in the top 5";
      - "#6: set font on part of a text node: setRangeFontName in the top 5".
  - **Other known misses,** each a `test.todo`: "main component of an instance: InstanceNode.getMainComponentAsync first", "switch to another page: PluginAPI.setCurrentPageAsync first", "find node by id: PluginAPI.getNodeByIdAsync first", "add a link to text: setRangeHyperlink in the top 5".

- [ ] **Step 3: Run it, and check it against the prototype**

  1. Run `npm run build:ts && env -u TOKO_ATLAS_LOG node --test dist/test/search-eval.test.js`. Expected: PASS, 6 tests and 8 todo. The diagnostics show the prototype's counts exactly: 10, 12, 62, 103 and 20.
  2. Run `env -u TOKO_ATLAS_LOG node docs/2026-12-14-stage-2-search-prototype.mjs`. Expected: the same numbers, from the new path.

- [ ] **Step 4: Commit**

  `jj describe -m "test: stage 2's question sets as search tests with pass bars"`, with a body naming the sets, the bars and #6's tests and to-dos. Then `jj new`.

---

### Task 4: Wording, README, and release 0.9.0

**Files:**
- Modify: `src/cli.ts`, `src/mcp.ts`, `README.md`, `package.json`, `package-lock.json`
- Test: `test/cli.test.ts`, `test/mcp.test.ts`

- [ ] **Step 1: Write the failing tests**

  - `test/cli.test.ts`: `run(["--help"]).stdout` includes `search <question...>   API members, types and field-notes entries for a plain-language question`.
  - `test/mcp.test.ts`, in "it lists three read-only tools with plain object schemas", where `description` is defined: `description("atlas_search")` includes `"field-notes entries"`, `"types"` and `"up to 7"`, and is at most 274 characters, today's length.

- [ ] **Step 2: Run them and see them fail**

  Run: `npm run build:ts && env -u TOKO_ATLAS_LOG node --test dist/test/cli.test.js dist/test/mcp.test.js`. Expected: FAIL on the help line and the description.

- [ ] **Step 3: Change the help line in `src/cli.ts` and the `atlas_search` description in `src/mcp.ts`**

  The wording is yours, within the tests. The description says what it finds (members, types and field-notes entries for a task or a runtime behaviour), up to 7 results, best first, and still to confirm a pick with `atlas_lookup`.

- [ ] **Step 4: Update `README.md`**

  - **Status line:** stage 2 shipped.
  - **The `search` row of the commands table:** up to 7 results (the 5 best API members or types and up to 2 field-notes entries), best first.
  - **The `search` paragraph:**
    - entry results;
    - type results;
    - an entry is printed once;
    - `--json` has a `kind` on every result, with entries carrying `key`, `kind`, `score`, `title` and `url`.
  - **The example:** run `env -u TOKO_ATLAS_LOG node dist/src/cli.js search bind a variable to a fill color` and paste it, abridged as today's is.
  - **The `atlas_search` line** in the MCP section.

- [ ] **Step 5: Run everything and commit the feature**

  1. Run `env -u TOKO_ATLAS_LOG npm test`. Expected: PASS.
  2. `jj describe -m "docs: search's new results in the help, the atlas_search description and the README"`, then `jj new`.

- [ ] **Step 6: Bump to 0.9.0 and commit the release**

  1. Run `npm version 0.9.0 --no-git-tag-version`. This updates `package.json` and `package-lock.json`.
  2. Run `env -u TOKO_ATLAS_LOG npm test` and `npm pack --dry-run`. Expected: PASS, and the pack lists `data/search-index.json`.
  3. `jj describe -m "release: 0.9.0"`, then `jj new`.

- [ ] **Step 7: Review, then release only with Louis's OK**

  1. A fresh reviewer checks the whole branch against the design. Fix what it finds in new changes.
  2. Ask Louis. With their OK:
     - `jj bookmark set main -r <release change>`, then `jj git push`.
     - Tag `v0.9.0` on the release commit with `git tag v0.9.0 <commit>`, then `git push origin v0.9.0`.
     - Wait for CI to pass on Node 22 and 26.
     - Run `npm whoami`. If it fails, ask Louis to run `npm login`.
     - Ask for a one-time code with `request_secret` right before `npm publish --otp`.
  3. Comment on #6: part 5 shipped in 0.9.0. Part 3's six questions are tests now: two pass, four are to-dos. Parts 3 and 4 stay open.
  4. `jj workspace forget stage2` and delete `<dir>`.
