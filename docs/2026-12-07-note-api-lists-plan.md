# field-notes API lists Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Link each field-notes entry to exactly the APIs its `- **APIs:**` line lists (members and types), fall back to today's code-span matching for entries without the line, show a type's entries in `lookup`, and label an entry with the type it was written for when Atlas stores it on a shared declaration.

**Architecture:** `parseNoteEntries` reads the line into `NoteEntry.apis`. A new pure `entryLinks(entry, index)` in `src/notes.ts` turns an entry into the member keys and type names it links to, throwing on a name the typings don't have; `scripts/build-index.ts` uses it in place of its inline `apiRefsInEntry` loop and records links on `Decl.notes` and the new `TypeInfo.notes`. `lookup`'s type result gains resolved `notes`, and `formatLookup` prints them. A link made from `ComponentNode.remove` is stored on `BaseNodeMixin.remove` with `on: ["ComponentNode"]`, which lookup and search print as a label (Louis's choice (b)).

**Tech Stack:** TypeScript (tsc 7), Node's test runner, ts-morph (build only). jj for commits.

**Spec:** `docs/2026-12-07-note-api-lists-design.md`

## Global Constraints

- A missed warning is worse than an extra one: an entry without the line keeps today's links (`apiRefsInEntry` on `title + "\n" + body`).
- The line: `- **APIs:** ` then code spans, or `none`. Items: `Type.member` (inherited members resolve to their declaring type), a `figma.…` chain, or a type name. Names as in `@figma/plugin-typings`.
- A listed name the typings don't have fails the build, naming `note#entry` and the name.
- Explicit lists are authoritative: they bypass `NEVER_LINKED` (`name`, `id`, `type`) and `MAX_OWNERS`.
- Nothing is hidden by type: a link on a shared declaration shows on every type that has it, labelled with the type(s) the entry named.
- Search indexing of types and ranking are out of scope (`#6` parts 5 first half and 3).
- Don't edit, commit or publish anything in field-notes (`vendor/field-notes` included); route problems through its thread.
- Own test runs use `env -u TOKO_ATLAS_LOG`.
- Commits with jj (`jj describe -m … && jj new`), ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nothing is pushed or published until Louis says so.

## Review Focus

1. An APIs line inside a fenced code block (an example in a safe pattern) is not the entry's line. Pinned in Task 1.
2. A malformed line (`- **APIs:** TBD`, no code spans and not `none`) fails loudly instead of silently falling back. Pinned in Task 1.
3. A wrongly cased or misspelled type or member (`variableComposedColor`, `ComponentNode.createInstanse`) fails the build rather than linking nothing. Pinned in Task 2.
4. Two listed names that resolve to one declaration (`ComponentNode.appendChild`, `FrameNode.appendChild`) give one link, not two. Pinned in Task 2.
5. A trailing call in a listed name (`figma.getNodeByIdAsync()`) is tolerated, the way code spans are elsewhere. Pinned in Task 1.

---

### Task 1: Parse the APIs line

**Files:**
- Modify: `src/index/types.ts` (`NoteEntry`)
- Modify: `src/notes.ts` (`parseNoteEntries`, new `NoteFormatError`)
- Test: `test/notes.test.ts`

**Interfaces:**
- Produces: `NoteEntry.apis?: string[] | "none"` (absent when the entry has no line); `class NoteFormatError extends Error`, message prefixed `` `${note}#${entry}: ` ``; `parseNoteEntries(note: string, markdown: string): NoteEntry[]` unchanged in signature, `body` unchanged in content (the line stays in it).

- [ ] **Step 1: Write the failing tests** in `test/notes.test.ts`

```ts
const md = (...lines: string[]) => ["## S", "### One", ...lines].join("\n");
const one = (...lines: string[]) => parseNoteEntries("notes/x.md", md(...lines))[0]!;

test("parseNoteEntries reads the APIs line: code spans, a trailing call dropped", () => {
  const e = one("- **Live-probed:** today", "- **APIs:** `ComponentNode.createInstance`, `figma.getNodeByIdAsync()`", "body");
  assert.deepEqual(e.apis, ["ComponentNode.createInstance", "figma.getNodeByIdAsync"]);
  assert.match(e.body, /\*\*APIs:\*\*/);
});

test("parseNoteEntries: `none` in any case, and no line at all", () => {
  assert.equal(one("- **APIs:** none").apis, "none");
  assert.equal(one("- **APIs:** None").apis, "none");
  assert.equal(one("no line here").apis, undefined);
});

test("parseNoteEntries ignores an APIs line inside fenced code", () => {
  assert.equal(one("```md", "- **APIs:** `PluginAPI.currentPage`", "```").apis, undefined);
});

test("parseNoteEntries rejects a malformed or repeated APIs line, naming the entry", () => {
  assert.throws(() => one("- **APIs:** TBD"), (e: unknown) => e instanceof NoteFormatError && e.message.startsWith("notes/x.md#one: "));
  assert.throws(() => one("- **APIs:** none", "- **APIs:** `PluginAPI.currentPage`"), NoteFormatError);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npm run build:ts && env -u TOKO_ATLAS_LOG node --test dist/test/notes.test.js`
Expected: FAIL (`NoteFormatError` not exported; `apis` undefined).

- [ ] **Step 3: Implement**

In `parseNoteEntries`, while collecting an entry's lines outside fences, match `/^[ \t]*- \*\*APIs:\*\*(.*)$/`. Value trimmed: `/^none$/i` → `"none"`; otherwise every `` `…` `` span on the line, trimmed, with a trailing `(…)` dropped (same rule as `apiRefsInEntry`); no spans → `NoteFormatError("<note>#<entry>: the APIs line lists no code spans and isn't \"none\"")`; a second line in the same entry → `NoteFormatError("<note>#<entry>: more than one APIs line")`. Set `apis` only when a line was found.

- [ ] **Step 4: Run the tests and the whole suite**

Run: `env -u TOKO_ATLAS_LOG npm test`
Expected: all pass (the pinned v5.9.0 notes have no APIs lines, so nothing else changes).

- [ ] **Step 5: Commit**

`jj describe -m "feat: read field-notes entries' APIs line (#6 part 4)" && jj new`

### Task 2: Link entries from their lists, types included

**Files:**
- Modify: `src/notes.ts` (new `entryLinks`)
- Modify: `src/index/types.ts` (`TypeInfo` both variants: `notes?: NoteRef[]`)
- Modify: `scripts/build-index.ts:139-155` (linking loop) and its stats line
- Test: `test/notes.test.ts`

**Interfaces:**
- Consumes: `NoteEntry.apis`, `NoteFormatError` (Task 1); `resolveChain` (`src/index/resolve.ts`); `apiRefsInEntry`.
- Produces: `interface EntryLink { key: string; on: string[] }`; `entryLinks(entry: NoteEntry, index: ApiIndex): { decls: EntryLink[]; types: string[] }` (one `EntryLink` per declaration, in list order); `NoteRef.on?: string[]` and `TypeInfo.notes?: NoteRef[]`, written by the build.

- [ ] **Step 1: Write the failing tests** in `test/notes.test.ts`

```ts
const entry = (apis?: string[] | "none", body = ""): NoteEntry => ({ note: "notes/x.md", entry: "x", title: "X", body, ...(apis ? { apis } : {}) });

test("entryLinks: a list links exactly its names, inherited members to their declaring type", () => {
  assert.deepEqual(entryLinks(entry(["ComponentNode.createInstance", "ComponentNode.appendChild", "figma.getNodeByIdAsync"]), index), {
    decls: [
      { key: "ComponentNode.createInstance", on: [] },
      { key: "ChildrenMixin.appendChild", on: ["ComponentNode"] },
      { key: "PluginAPI.getNodeByIdAsync", on: [] },
    ],
    types: [],
  });
  // A longer chain is labelled with the type its walk reached.
  assert.deepEqual(entryLinks(entry(["figma.currentPage.appendChild"]), index).decls, [{ key: "ChildrenMixin.appendChild", on: ["PageNode"] }]);
  assert.deepEqual(entryLinks(entry(["VariableComposedColor"]), index), { decls: [], types: ["VariableComposedColor"] });
});

test("entryLinks: two names for one declaration link once, with both labels; a list may name name, id or type", () => {
  assert.deepEqual(entryLinks(entry(["ComponentNode.appendChild", "FrameNode.appendChild"]), index).decls, [
    { key: "ChildrenMixin.appendChild", on: ["ComponentNode", "FrameNode"] },
  ]);
  assert.deepEqual(entryLinks(entry(["BaseNodeMixin.name"]), index).decls, [{ key: "BaseNodeMixin.name", on: [] }]);
});

test("entryLinks: none links nothing; no list falls back to code-span matching", () => {
  const body = "Use `figma.variables.setBoundVariableForPaint()` here.";
  assert.deepEqual(entryLinks(entry("none", body), index), { decls: [], types: [] });
  assert.deepEqual(entryLinks(entry(undefined, body), index), { decls: [{ key: "VariablesAPI.setBoundVariableForPaint", on: [] }], types: [] });
});

test("entryLinks rejects a name the typings don't have, naming the entry and the name", () => {
  for (const bad of ["ComponentNode.createInstanse", "variableComposedColor", "figma"]) {
    assert.throws(() => entryLinks(entry([bad]), index), (e: unknown) => e instanceof NoteFormatError && e.message.includes(`notes/x.md#x: "${bad}"`), bad);
  }
});
```

Also replace the test "no note links a bare name, id or type" with "fallback matching never links name, id or type": for every `index.notes` entry without `apis`, no `entryLinks(e, index).decls[].key` matches `/\.(name|id|type)$/`.

- [ ] **Step 2: Run them to see them fail**

Run: `npm run build:ts && env -u TOKO_ATLAS_LOG node --test dist/test/notes.test.js`
Expected: FAIL (`entryLinks` not exported).

- [ ] **Step 3: Implement `entryLinks`, then use it in the build**

`apis` undefined → each `apiRefsInEntry(title + "\n" + body)` key with `on: []`, `types: []`. `"none"` → empty. Otherwise per name: one part → a type if `Object.hasOwn(index.types, name)` (exact case); two or more → `resolveChain`, a `key` result links that declaration; anything else → `NoteFormatError("<note>#<entry>: \"<name>\" isn't in the typings")`. The label is the type the name reached its member on: `parts[0]` for `Type.member`; for a longer chain, the `typeRef` of the chain without its last part (`figma.currentPage` → `PageNode`). It goes in `on` only when it differs from the result's `owner`, without repeats. In `build-index.ts`, attach each entry's `decls` to `decls[key].notes` as `{ note, entry, on }` (`on` omitted when empty) and its `types` to `types[name].notes`, skipping an existing `{note, entry}` as today; the stats line adds `and N types`.

- [ ] **Step 4: Run the whole suite**

Run: `env -u TOKO_ATLAS_LOG npm test`
Expected: all pass, with the build's stats unchanged for declarations (no pinned entry has a list yet).

- [ ] **Step 5: Commit**

`jj describe -m "feat: link a field-notes entry to the APIs it lists, types included (#6 part 4)" && jj new`

### Task 3: `lookup` shows a type's entries

**Files:**
- Modify: `src/notes.ts` (`notesFor` takes any `{ notes?: NoteRef[] }`)
- Modify: `src/lookup.ts` (type result)
- Modify: `src/format.ts` (`formatLookup`, case `"type"`)
- Test: `test/lookup.test.ts`, `test/format.test.ts`

**Interfaces:**
- Consumes: `TypeInfo.notes` (Task 2).
- Produces: `LookupResult` type variant `{ kind: "type"; query: string; name: string; info: TypeInfo; notes: NoteEntry[] }`; `notesFor(index: ApiIndex, holder: { notes?: NoteRef[] }): NoteEntry[]`.

- [ ] **Step 1: Write the failing tests**

```ts
// test/lookup.test.ts
const composed = { note: "notes/variables-and-tokens.md", entry: "a-composed-colours-opacity-applies-only-when-its-colour-is-fully-opaque" };
test("a type result carries its linked entries", () => {
  const idx = structuredClone(loadIndex());
  idx.types.VariableComposedColor!.notes = [composed];
  const r = lookup(idx, "VariableComposedColor");
  assert.equal(r.kind, "type");
  assert.deepEqual(r.kind === "type" && r.notes.map((n) => n.entry), [composed.entry]);
  const p = lookup(idx, "PaintStyle");
  assert.deepEqual(p.kind === "type" && p.notes, []);
});

// test/format.test.ts
test("formatLookup lists a type's field notes, for aliases and interfaces", () => {
  const idx = structuredClone(loadIndex());
  idx.types.VariableComposedColor!.notes = [composed];
  idx.types.PaintStyle!.notes = [composed];
  for (const name of ["VariableComposedColor", "PaintStyle"]) {
    const text = formatLookup(lookup(idx, name), idx);
    assert.match(text, /\n  Field notes:\n  - A composed colour's opacity applies only when its colour is fully opaque: https:\/\/github\.com\/muloka\/figma-plugin-field-notes\/blob\/v[\d.]+\/notes\/variables-and-tokens\.md#a-composed-colours/, name);
  }
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npm run build:ts && env -u TOKO_ATLAS_LOG node --test dist/test/lookup.test.js dist/test/format.test.js`
Expected: FAIL (no `notes` on type results; no "Field notes:" for types).

- [ ] **Step 3: Implement**

Both `kind: "type"` returns in `lookup` add `notes: notesFor(index, info)`. `formatLookup` appends `formatNotes(r.notes)` to both the alias and the interface text. MCP `atlas_lookup` and `--json` pick this up with no further change.

- [ ] **Step 4: Run the whole suite**

Run: `env -u TOKO_ATLAS_LOG npm test`
Expected: all pass.

- [ ] **Step 5: Commit**

`jj describe -m "feat: lookup shows a type's field-notes entries (#6 part 5)" && jj new`

### Task 4: Label an entry with the type it was written for

**Files:**
- Modify: `src/notes.ts` (`notesFor` returns `LinkedNote[]`)
- Modify: `src/format.ts` (`formatNotes`, and `formatSearch`'s note lines)
- Modify: `src/search.ts` (`describeHits` notes carry `on`)
- Modify: `src/lookup.ts` (member result `notes: LinkedNote[]`)
- Test: `test/format.test.ts`, `test/search.test.ts`

**Interfaces:**
- Consumes: `NoteRef.on` (Task 2), `notesFor` (Task 3).
- Produces: `type LinkedNote = NoteEntry & { on?: string[] }`; `notesFor(index, holder): LinkedNote[]`, copying the ref's `on`; search hit notes `{ title: string; url: string; on?: string[] }`.

- [ ] **Step 1: Write the failing tests**

On a `structuredClone(loadIndex())` whose `decls["BaseNodeMixin.remove"].notes` is set to `[{ note: "notes/dynamic-page-and-events.md", entry: "a-deleted-component-still-resolves-by-id-with-parent-null-and-removed-false", on: ["ComponentNode", "ComponentSetNode"] }]`:

- `formatLookup(lookup(idx, "FrameNode.remove"), idx)` contains the line `  - (ComponentNode, ComponentSetNode) A deleted component still resolves by id, with parent: null and removed: false: https://…#a-deleted-component-still-resolves-by-id-with-parent-null-and-removed-false` (the entry shows through a sibling type, labelled);
- `formatSearch("q", describeHits(idx, [{ key: "BaseNodeMixin.remove", score: 1 }]))` contains `  - field notes (ComponentNode, ComponentSetNode): A deleted component still resolves by id`;
- a ref without `on` prints as today: `  - <title>: <url>` and `  - field notes: <title>: <url>`;
- `describeHits(...)[0].notes[0].on` deep-equals `["ComponentNode", "ComponentSetNode"]`, and is absent for a ref without `on` (for `--json`).

- [ ] **Step 2: Run them to see them fail**

Run: `npm run build:ts && env -u TOKO_ATLAS_LOG node --test dist/test/format.test.js dist/test/search.test.js`
Expected: FAIL (no labels).

- [ ] **Step 3: Implement**

`notesFor` maps each ref to its entry plus the ref's `on` when present. The label is `(` + `on.join(", ")` + `)`: in `formatNotes` it goes before the title, `  - (A, B) Title: url`; in `formatSearch`, after "field notes", `  - field notes (A, B): Title: url`. The once-per-answer rule stays keyed by URL.

- [ ] **Step 4: Run the whole suite**

Run: `env -u TOKO_ATLAS_LOG npm test`
Expected: all pass.

- [ ] **Step 5: Commit**

`jj describe -m "feat: label a field-notes entry with the type it was written for (#6 part 4)" && jj new`

### Task 5: Pin field-notes v5.10.0, which has the lists

field-notes v5.10.0, commit `a5e721f4672bc3d58b660f8675790208a15d5ed2`, released 2026-12-07 with all 93 lists (7 `none`, 350 names). Its lint rules and `scripts/lint_plugin.py` are unchanged since v5.9.0, so the port's header comments only change their version.

**Files:**
- Modify: `atlas.config.json`; the version in the header comments of `src/lint.ts`, `src/lexer.ts`, `src/rules/types.ts`, `src/rules/run.ts`; the pin in `test/config.test.ts`, `test/index-build.test.ts`, `test/cli.test.ts`, `test/search.test.ts`, `test/notes.test.ts`
- Modify: `README.md` (one paragraph under the command table: how entries link, that a label names the type an entry was written for, and that `lookup` shows a type's entries)
- Test: `test/notes.test.ts`, `test/lookup.test.ts`, and whichever expectation lists change

- [ ] **Step 1: Move the pin and build**

Run: `env -u TOKO_ATLAS_LOG npm test`
Expected: the build succeeds. If it fails with `NoteFormatError`, send the entry and name to the field-notes thread and stop; don't patch around it.

- [ ] **Step 2: Add the real-data tests** in `test/notes.test.ts` (and `lookup.test.ts` for the type)

- every pinned entry has an APIs line: `index.notes.every((e) => e.apis !== undefined)`;
- `notes/dynamic-page-and-events.md#a-deleted-component-still-resolves-by-id-with-parent-null-and-removed-false` links `ComponentNode.createInstance` and `ChildrenMixin.appendChild` (labelled `ComponentNode`), and not `BuzzAPI.createInstance` or `TableCellNode.parent`;
- `lookup(index, "VariableComposedColor")` notes include `a-composed-colours-opacity-applies-only-when-its-colour-is-fully-opaque`;
- `TimerAPI.start` has no `each-segment-from-getstyledtextsegmentsfontname-…` note;
- `BaseNonResizableTextMixin.fontName` has no `figmauipostmessage-sends-map-set-and-date-as--and-throws-on-functions-and-figmamixed` note.

If a list in field-notes disagrees with one of the last four, raise it with the field-notes thread rather than changing the test.

- [ ] **Step 3: Update the expectation lists that moved**

`test/search.test.ts` ("a trap's warnings") and `test/format.test.ts` (`notesFor`, once-per-answer) list `SceneNodeMixin.setBoundVariable`'s entries. Set them to the new links, and in the commit message name each entry added or dropped.

- [ ] **Step 4: README and full run**

Run: `env -u TOKO_ATLAS_LOG npm test`
Expected: all pass.

- [ ] **Step 5: Commit, and hand the release to Louis**

`jj describe -m "feat: field-notes v5.10.0: each entry lists its APIs, so notes link only where they apply (#6 part 4)" && jj new`. Release (0.7.0, since `lookup` output changes), push, CI, npm and the #6 comment follow the usual flow when Louis says so.
