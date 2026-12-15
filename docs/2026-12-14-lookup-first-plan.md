# Lookup first (0.9.1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A code name in a search question that `lookup` resolves to exactly one member or type comes first among the API results, and a deprecated name brings its replacement. Released as 0.9.1.

**Architecture:** A new `src/search-names.ts` finds the code names in a question, resolves each with `lookup` behind two guards, and places the results it finds in 0.9.0's answer. `search()` runs it after ranking, with the API index from the memoised `loadIndex()`. The search index, `searchWith()`, `describeHits()`, the formatters, the CLI and the MCP server don't change. The only visible addition is `named: true` on named results in `--json`.

**Tech Stack:** TypeScript 7.0.2, Node's test runner, MiniSearch 7.2.0.

**Spec:** [`docs/2026-12-14-lookup-first-design.md`](2026-12-14-lookup-first-design.md), approved by Louis on 2026-12-14. Its numbers were measured with the reference rule at the end of this plan; the build must reproduce them.

## Global Constraints

- **Node** `>=22`; CI runs Node 22 and 26. `tsconfig.json` doesn't change, and imports use `.ts` extensions.
- **Tests** use `node:test` and `node:assert/strict` and run from `dist/`. Always run them as `env -u TOKO_ATLAS_LOG …`, because Louis's shell sets the variable to their real usage log. One file: `npm run build:ts && env -u TOKO_ATLAS_LOG node --test dist/test/<name>.test.js`. All: `env -u TOKO_ATLAS_LOG npm test`.
- **The ranking doesn't change.** `src/search-options.ts`, `searchWith()` and `data/search-index.json` stay as in 0.9.0. No new dependency; `minisearch` stays at exactly `7.2.0`.
- **`lookup` and `check` never load the search index**, as today. `search()` may call `loadIndex()`, which is memoised.
- **The usage log doesn't change.** `searchLogEntry` records result keys only; `named` never reaches it.
- **Nothing else visible changes:** text output, `--help` and `atlas_search`'s description stay as they are. `--json` gains only `named: true`.
- **Bars only go up.** Never lower a bar or edit a question set to make a test pass. If a number differs from the design's, compare with the reference rule and find the difference.
- **Don't touch `vendor/field-notes`.** No real Figma file keys or node IDs in tests.
- **Work in the jj workspace `stage2`**, on top of the design change (`nyynymxu`).
- **Commits:** run `jj describe -m "<message>"`, then `jj new`, and don't push. Every message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Pushing, tagging and publishing happen only in Task 2, and only with Louis's OK.

## Review Focus

1. **A code name followed by punctuation,** such as "How do I use figma.on?" or "figma.ui.on, figma.ui.off.", is read without the punctuation, and each name is named in order. Tests in Task 1.
2. **More code names than API places,** such as six `figma.*` and `figma.ui.*` handler names. The first five are named, in question order, and the answer still has at most 5 API results. Test in Task 1.
3. **A deprecated member without a replacement,** such as `LayoutMixin.constrainProportions` (one of 10), names nothing and isn't shown. Test in Task 1.
4. **Two forms of one member,** such as "figma.ui.on and UIAPI.on", name it once. Test in Task 1.
5. **A type name in another case,** even inside backticks (`` `rgba` ``, `` `fontname` ``), names nothing. Test in Task 1.

---

## File structure

```
src/search-names.ts        new: codeNames(), resolveName(), namedFirst(), NamedHit
src/search.ts              SearchHit gains named?: true; search() runs namedFirst after searchWith
test/search-names.test.ts  new
test/search.test.ts        prebuilt-versus-fresh test runs namedFirst on the fresh side
test/search-eval.test.ts   real-question "seen" bar 12 → 13
test/cli.test.ts           --json named test
README.md, package.json, package-lock.json   Task 2
```

---

### Task 1: Code names lead search

**Files:**
- Create: `src/search-names.ts`, `test/search-names.test.ts`
- Modify: `src/search.ts` (`SearchHit`, `search()`)
- Test: `test/search.test.ts`, `test/search-eval.test.ts`, `test/cli.test.ts`

**Interfaces:**
- Consumes: `lookup(index: ApiIndex, query: string): LookupResult` from `src/lookup.ts`; `ApiIndex` (`globals`, `types`, `decls`) from `src/index/types.ts`; `loadIndex()` from `src/index/load.ts`; `searchWith()` and `SearchHit` from `src/search.ts`.
- Produces, in `src/search-names.ts`:
  - `interface NamedHit { key: string; kind: "member" | "type" }`;
  - `codeNames(index: ApiIndex, question: string): string[]`, the code names as written, in question order, duplicates kept;
  - `resolveName(index: ApiIndex, name: string): NamedHit | null`;
  - `namedFirst(index: ApiIndex, question: string, hits: SearchHit[], apiLimit = 5): SearchHit[]`, which returns `hits` itself when nothing is named.
- Produces, in `src/search.ts`: `SearchHit` gains `named?: true`, so `ApiResult` has it too. `search(question, limits)` returns `namedFirst(loadIndex(), question, searchWith(engine, question, limits), limits?.api ?? 5)`.

- [ ] **Step 1: Write the failing tests**

  `test/search-names.test.ts`, with these helpers:

  ```ts
  const index = loadIndex();
  const firstApi = (q: string) => search(q).find((h) => h.kind !== "entry")?.key;
  const namedKeys = (q: string) => search(q).filter((h) => h.named).map((h) => h.key);
  ```

  1. **"codeNames reads code names in question order, and never a plain word"**, as a table of `codeNames(index, q)`:

     | Question | Names |
     |---|---|
     | `my figma.on('run') handler never fires` | `["figma.on"]` |
     | `` `await figma.loadAllPagesAsync()` `` | `["await", "figma.loadAllPagesAsync"]` |
     | `selection[0]?.fills is mixed` | `["selection[0]?.fills"]` |
     | `why does flatten() destroy input nodes` | `["flatten"]` |
     | `use getNodeById` | `["getNodeById"]` |
     | `RGBA color format` | `["RGBA"]` |
     | `UIAPI is undefined` | `["UIAPI"]` |
     | `RGBA?` | `["RGBA"]` |
     | `flatten` | `["flatten"]` |
     | `Variable binding on text` | `[]` |
     | `How do I use figma.on?` | `["figma.on"]` |
     | `figma.ui.on, figma.ui.off.` | `["figma.ui.on", "figma.ui.off"]` |

  2. **"resolveName resolves like lookup, behind the two guards"**, as a table of `resolveName(index, name)`:
     - `figma.on` → `{ key: "PluginAPI.on", kind: "member" }`;
     - `figma.ui.on` → `UIAPI.on`;
     - `figma.getNodeById` → `PluginAPI.getNodeByIdAsync`;
     - `instance.mainComponent` → `InstanceNode.mainComponent`;
     - `RGBA` → `{ key: "RGBA", kind: "type" }`;
     - `UIAPI` → `{ key: "UIAPI", kind: "type" }`;
     - `null` for `console.error`, `response.status`, `node.bounds`, `node.on`, `fontName`, `rgba`, `setBoundVariable`, `LayoutMixin.constrainProportions` and `selection[0]?.fills`.

  3. **"the nine names with an ignored word come first among API results":** `firstApi(name) === key` for each pair:
     - `figma.on` → `PluginAPI.on`;
     - `figma.ui.on` → `UIAPI.on`;
     - `figma.codegen.on` → `CodegenAPI.on`;
     - `figma.parameters.on` → `ParametersAPI.on`;
     - `figma.devResources.on` → `DevResourcesAPI.on`;
     - `PageNode.on`, `RGBA.a`, `GridTrackReorderEntry.from` and `GridTrackReorderEntry.to` → themselves.

  4. **"a resolved name comes first among API results":** `firstApi(q)` for each pair:
     - `figma.getNodeById` → `PluginAPI.getNodeByIdAsync`;
     - "RGBA color format" → `RGBA`;
     - "why does flatten() destroy input nodes" → `PluginAPI.flatten`;
     - "my figma.on('run') handler never fires" → `PluginAPI.on`;
     - `` `await figma.loadAllPagesAsync()` `` → `PluginAPI.loadAllPagesAsync`;
     - "How do I use figma.on?" → `PluginAPI.on`.

  5. **"words that only look like code name nothing they don't mean":** `namedKeys(q)` for each:
     - `[]` for "console.error in code.js", "fetch response.status in plugin", "Variable binding on text", `node.on`, `` `rgba` `` and `` `fontname` ``;
     - "node.bounds vs absoluteBoundingBox" → `["DimensionAndPositionMixin.absoluteBoundingBox"]`;
     - "fontName returns figma.mixed" → `["PluginAPI.mixed"]`.

  6. **"a deprecated member without a replacement names nothing":** assert first that `index.decls["LayoutMixin.constrainProportions"]` is deprecated and has no `replacement`. Then `namedKeys` of that name is `[]`, and no result has that key.

  7. **"named results take API places in question order; entries keep theirs":**
     - "figma.on and figma.off" → `namedKeys` is `["PluginAPI.on", "PluginAPI.off"]`;
     - "figma.ui.on, figma.ui.off." → `["UIAPI.on", "UIAPI.off"]`;
     - "figma.getNodeById vs figma.getNodeByIdAsync" → `["PluginAPI.getNodeByIdAsync"]`;
     - "figma.ui.on and UIAPI.on" → `["UIAPI.on"]`;
     - "surrogate `from`" → the kinds are `["entry", "member"]`, and the second result is `GridTrackReorderEntry.from` with `named: true` and `score: 0`, since the ranking didn't find it;
     - "my figma.on('run') handler never fires" and "figma.getNodeById returns null" → `search(q)[0].kind === "entry"`;
     - "hot reload" → no result is named;
     - `search("figma.on and figma.off", { api: 0 })` → every result is an entry, and none is named.

  8. **"more names than API places: the first five are named":** for "figma.on figma.off figma.once figma.ui.on figma.ui.off figma.ui.once":
     - `namedKeys` is `["PluginAPI.on", "PluginAPI.off", "PluginAPI.once", "UIAPI.on", "UIAPI.off"]`;
     - there are exactly 5 API results.

  9. **"every live member by Owner.member and every type by its name comes first among API results":**
     - Loop over every non-deprecated key of `index.decls` and every key of `index.types`; that's 1,619 searches, under a second.
     - Collect each `name` where `firstApi(name) !== name`, and `assert.deepEqual(misses, [])`.

  In `test/search.test.ts`, "the prebuilt index answers like a fresh one":
  - set `expected = namedFirst(loadIndex(), question, searchWith(fresh, question))`;
  - add "figma.on and figma.off" to its questions.

  A named result the ranking didn't find has score 0 on both sides, which the existing tolerance accepts.

  In `test/search-eval.test.ts`, change the real-question bar to `atLeast(t, "seen", sets.real, seen, 13)`, and rename the test to "real questions: right first at least 10 of 13, seen at least 13 of 13".

  In `test/cli.test.ts`, add **"search --json marks named results, and only them"**. Take `run(["search", "--json", "figma.on", "and", "figma.off"])`:
  - the keys of the results with `named === true` are `["PluginAPI.on", "PluginAPI.off"]`;
  - each named result has `kind` `"member"` and a string `summary`;
  - every other result has no `named` key (`!Object.hasOwn(h, "named")`).

- [ ] **Step 2: Run them and see them fail**

  Run: `npm run build:ts`.

  Expected: compile errors, because `src/search-names.ts` and `SearchHit.named` don't exist yet.

- [ ] **Step 3: Write `src/search-names.ts`**

  - Follow the reference rule at the end of this plan exactly: its regexes, guards, order and placement. It's what the design's numbers were measured with.
  - A result that isn't named must not get a `named` key at all, not even `named: undefined`.
  - A named result keeps the ranking's score for its key, or 0 if the ranking didn't find it.
  - Import `SearchHit` with `import type`, so `src/search.ts` and `src/search-names.ts` don't import each other at run time.

- [ ] **Step 4: Wire it into `src/search.ts`**

  - Add `named?: true` to `SearchHit`, with a one-line doc: set only on a result named in the question.
  - In `search()`, apply `namedFirst` as the Interfaces block says.
  - `searchWith()` doesn't change.

- [ ] **Step 5: Run the tests and see them pass**

  1. Run: `npm run build:ts && env -u TOKO_ATLAS_LOG node --test dist/test/search-names.test.js dist/test/search.test.js dist/test/search-eval.test.js dist/test/cli.test.js`. Expected: PASS.
  2. Check that the eval's diagnostics match the design: real 10/13 first and 13/13 seen; behaviour 62/115 and 103/115; API 20/30; repo 9/14 and 13/14.
  3. Run: `env -u TOKO_ATLAS_LOG npm test`. Expected: PASS.
  4. Run `wc -l < ~/.toko-atlas/usage.jsonl` before and after the tests. The number must not change.

- [ ] **Step 6: Commit**

  `jj describe -m "feat: search puts a code name that lookup resolves first among API results"`, then `jj new`.

---

### Task 2: README, and release 0.9.1

**Files:**
- Modify: `README.md`, `package.json`, `package-lock.json`

- [ ] **Step 1: Add the README sentence**

  In the `search` paragraph, after "…in one list, best first.", add one sentence. It says:
  - a code name in the question that `lookup` resolves to one member or type comes first among the API results;
  - for a deprecated name, its replacement comes first;
  - `--json` marks such a result `named: true`;
  - it keeps its own score, so `--json` scores aren't always in descending order.

  Nothing else in the README changes.

- [ ] **Step 2: Commit the docs**

  1. Run `env -u TOKO_ATLAS_LOG npm test`. Expected: PASS.
  2. `jj describe -m "docs: the README says a resolved code name comes first in search"`, then `jj new`.

- [ ] **Step 3: Bump to 0.9.1 and commit the release**

  1. Run `npm version 0.9.1 --no-git-tag-version`. This updates `package.json` and `package-lock.json`.
  2. Run `env -u TOKO_ATLAS_LOG npm test` and `npm pack --dry-run`. Expected: PASS, and the pack lists `data/search-index.json`.
  3. `jj describe -m "release: 0.9.1"`, then `jj new`.

- [ ] **Step 4: Review, then release only with Louis's OK**

  1. A fresh reviewer checks the whole branch against the design. Fix what it finds in new changes.
  2. Before pushing, scan the diff from `main` for private paths and keys.
  3. Ask Louis. With their OK:
     - `jj bookmark set main -r <release change>`, then `jj git push`.
     - Tag `v0.9.1` on the release commit with `git tag v0.9.1 <commit>`, then `git push origin v0.9.1`.
     - Wait for CI to pass on Node 22 and 26.
     - Run `npm whoami`. If it fails, ask Louis to run `npm login`.
     - Ask for a one-time code with `request_secret`, right before `npm publish --otp`.
     - Check that `npm view toko-atlas version` gives 0.9.1.
     - Check that `env -u TOKO_ATLAS_LOG npx -y toko-atlas@0.9.1 search figma.on` prints `PluginAPI.on` first.
  4. Ask Louis whether to keep the `stage2` workspace or forget it and delete its folder.

---

## Reference rule (measured)

The scratch run behind the design's numbers used this. `index` is the `ApiIndex`, and `lookup` is `src/lookup.ts`'s.

The final review found two false promotions in it, and the build narrows `codeNames`: a backticked span counts whole only when it is one name (a longer one is read like the rest of the question), and a call needs `(` right after the name. The design's numbers hold with the change.

```js
const CHAIN = /[A-Za-z_$][\w$]*(?:(?:\?\.|\.)[A-Za-z_$][\w$]*|\[[^\]]*\])*/g;
const hasCase = (t) => /[a-z0-9][A-Z]/.test(t);

function codeNames(index, q) {
  const out = [];
  for (const m of q.matchAll(/`([^`]+)`/g)) for (const c of m[1].matchAll(CHAIN)) out.push(c[0]);
  const outside = q.replace(/`[^`]+`/g, " ");
  const whole = outside.trim().replace(/[?.!,:;]+$/, "");
  if (!out.length && /^[A-Za-z_$][\w$]*$/.test(whole)) return [whole];
  for (const c of outside.matchAll(CHAIN)) {
    const t = c[0], after = outside.slice(c.index + t.length);
    const dotted = /[.[]/.test(t), call = /^\s*\(/.test(after);
    const caps = /^[A-Z][A-Z0-9]+$/.test(t) && Object.hasOwn(index.types, t);
    if (dotted || hasCase(t) || call || caps) out.push(t);
  }
  return out;
}

function resolveName(index, t) {
  const parts = t.replace(/\?\./g, ".").replace(/\[[^\]]*\]/g, "").split(".");
  const root = parts[0], last = parts.at(-1);
  if (parts.length > 1 && !Object.hasOwn(index.globals, root) && !Object.hasOwn(index.types, root) && !hasCase(last)) return null;
  const r = lookup(index, t);
  if (r.kind === "member") {
    const key = r.decl.deprecated ? r.decl.replacement : r.key;
    return key && index.decls[key] && !index.decls[key].deprecated ? { key, kind: "member" } : null;
  }
  if (r.kind === "type" && parts.length === 1 && root === r.name) return { key: r.name, kind: "type" };
  return null;
}

function namedFirst(index, q, hits, apiLimit = 5) {
  const found = [];
  for (const t of codeNames(index, q)) {
    const n = resolveName(index, t);
    if (n && !found.some((f) => f.key === n.key)) found.push(n);
  }
  const promo = found.slice(0, apiLimit);
  if (!promo.length) return hits;
  const own = new Map(hits.map((h) => [h.key, h.score]));
  const keys = promo.map((p) => p.key);
  const api = [
    ...promo.map((p) => ({ ...p, score: own.get(p.key) ?? 0, named: true })),
    ...hits.filter((h) => h.kind !== "entry" && !keys.includes(h.key)),
  ].slice(0, apiLimit);
  const out = [];
  let a = 0;
  for (const h of hits) out.push(h.kind === "entry" ? h : api[a++]);
  return [...out, ...api.slice(a)];
}
```
