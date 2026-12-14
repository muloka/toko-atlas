# Stage 2: search the field notes, design

*Written 2026-12-14. That day Louis decided three things: results are ordered in one list sorted by score; stage 2 keeps the scope below, so part 3 of #6 stays open; and the 13 real questions from Louis's usage log become public test data. Every number and pass bar here comes from the reference prototype beside this doc, [`2026-12-14-stage-2-search-prototype.mjs`](2026-12-14-stage-2-search-prototype.mjs), run on the question sets in [`test/data/search-questions.json`](../test/data/search-questions.json). The calls marked **(my call)** are Claude's, for Louis to check.*

## Why

Agents ask `search` two kinds of question. Some ask which API does a task ("get all instances of a component"). Others ask how the API behaves ("development plugin reloads when its folder's files change on disk"). Most of the 13 real questions in the usage log that have an answer are about behaviour.

The answers to behaviour questions are in the field notes, but `search` only ranks API members. An entry reaches the agent only when it's linked under a member that happened to rank. On held-out behaviour questions the right entry was in the answer 57% of the time, on average as the 5th thing the agent read. It was never the first.

A bug makes it worse. The index splits camelCase names into words, but the question isn't split, so `getInstancesAsync` on its own returns nothing.

**Success:** an agent that asks about a runtime behaviour finds the field-notes entry that answers it in the first few lines, and an agent that asks for an API still gets it.

## Goals

- `search` returns field-notes entries and Plugin API types as results, alongside API members, in one list sorted by score: up to 5 members or types, and up to 2 entries.
- Types become searchable. This is part 5 of [#6](https://github.com/muloka/toko-atlas/issues/6).
- The question is split into words the way the index is, so camelCase names in a question match.
- The evaluation becomes tests with pass bars, so any later ranking change is measured. The six questions in part 3 of #6 join them: the two that pass as tests, the four that don't as to-dos. Part 3 stays open (decided by Louis).
- The usage log records entries and types among the results, so the next ranking pass can learn from them.

## Non-goals

- **The other ranking ideas from the [vision](2026-12-05-vision.md):** putting async replacements above restricted sync APIs, synonyms such as link → hyperlink, and boosts from field-notes rules. They're for a later pass, measured by the same tests. The misses they target stay (below).
- **Stemming** (treating "loaded" as "load"). It was tested and made results worse.
- **Embeddings or any other new search method.** MiniSearch stays the only search dependency.
- **`lookup` and `check`.** Unchanged.
- **Loose note linking** (#6, part 4).
- **Any change to field-notes.** Entries come from the pinned release (v5.20.4) as they are. Changes there go through its own thread.

## Anti-goals

These would make it a failure even if it technically works:
- **Losing API answers.** The ranking among API results must not get worse: the test set keeps 9 right first and 13 in the top three.
- **Bloating the agent's context.** At most 2 entries per answer, and an entry printed as a result isn't printed again under an API. Answers to behaviour questions grow from about 9.9 to 11.2 items.
- **A noticeably slower command line.** No new dependency. `lookup` and `check` still don't load the search index.
- **Tuning to the test.** The bars are today's numbers. A ranking change is justified on the held-out questions as a whole, not by fixing single questions.

## Constraints

- TypeScript 7, test-first, tests run from `dist/` by `node --test`, as in stages 1 and 3.
- MiniSearch stays pinned at `7.2.0`. The search index stays prebuilt by `scripts/build-index.ts`, and the build and `search()` keep sharing one set of options in `src/search-options.ts`, since `MiniSearch.loadJSON` needs the options the index was built with.
- Entries come from `index.notes` in `data/api-index.json`, which already holds each entry's title and body. No new data source.
- The usage log never records code or file paths. Entry ids are paths in field-notes, not the user's files, so they're fine.
- jj for version control. Release as 0.9.0, since the `--json` shape of `search` changes. Publishing needs a one-time code from Louis.

## Approaches

All numbers are against the shipped index (typings 1.143.0, field-notes v5.20.4). The table's two rows come from the reference prototype. The numbers for the other approaches come from the scratchpad runs that came before it. "Seen" means the right answer appears anywhere in what the agent reads. The question sets:

- **Real:** 13 questions from the usage log, labelled by Claude (appendix).
- **Behaviour:** 115 held-out questions, one per field-notes entry. A separate agent wrote them from each entry's title and API list, without knowing how search works, phrased as the symptom an agent would hit before knowing the finding.
- **API:** 30 held-out questions from that agent, asking which API does a task.
- **Test:** the 14 questions in `test/search.test.ts`.

**Where entries go: decided, one list sorted by score** (Louis, 2026-12-14).

| | Real: right first | Real: seen | Behaviour: right first | Behaviour: seen | API: in results | API: right first |
|---|---|---|---|---|---|---|
| Shipped | 31% | 69% | 0% | 57% | 67% | 40% |
| **One list by score** (this design) | **77%** (10/13) | **92%** (12/13) | **54%** (62/115) | **90%** (103/115) | 67% (20/30) | 30% (9/30) |

On average, the right answer is the 2nd thing read, for every kind of question. Shipped, it's the 5th for behaviour questions, the 2nd for API questions and the 4th for real ones (measured on the held-out half not used for tuning).

The costs:
- **API questions:** right-first falls from 40% to 30%, though the API is still about the second thing read.
- **The test set:** right-first over the whole list falls from 9 to 8 of 14. It loses "create image from bytes", where the entry "`figma.createImage()` caps dimensions at 4096 px and rejects empty or invalid bytes" now comes before `createImage`.
- **A loosely related entry can come first.** For "create a component set from variants", the entry "createSlot() on each variant makes a separate slot property, …" now comes before `combineAsVariants`, which is still first among API results.
- **Strict labels undercount it.** "bind a variable to a fill" now opens with the entry saying `setBoundVariable` can't bind paints, which is the most useful first line, but it's scored as a miss.

Considered instead:
- **Entries only under API results, as today,** plus the camelCase fix and types. Cheap, but behaviour questions reach their entry only about 70% of the time, and never first.
- **Entries in a section of their own.** After the API results, an entry is never first. Before them, an API is never first, so right-first on the test set falls to 0 of 14.
- **One list with no limit on entries.** Entries crowd out APIs: test-set right-first falls from 64% to 43% (measured with stemming on).
- **An entry goes first only when it scores at least 1.25 times the top API.** This holds the test set at 9 of 14, but puts the right entry first for fewer behaviour questions (44%). The 1.25 was tuned on 57 model-written questions, so it would be a magic number to maintain.
- **Entries first unless the question names an API.** This gets it backwards. Task questions rarely name an API, while behaviour questions often do ("strokeWeight setBoundVariable").

Also tested and dropped:
- **Stemming:** test-set right-first fell from 64% to 50%.
- **Searching for a camelCase name unsplit as well as split:** cost 3 behaviour questions and gained nothing.
- **Indexing type-alias definitions:** no gain.

## Design

### What search covers

The prebuilt search index gets two new kinds of record next to the 1,255 API members. Each record carries its `kind`, stored so `search()` can read it back.

- **Member** (`kind: "member"`): unchanged. Id `Owner.member`; fields `member` and `owner` (split into words) and `doc` (first 600 characters).
- **Type** (`kind: "type"`), one for each of the 391 interfaces and type aliases in `index.types`: id is the type name, such as `VariableComposedColor`; `member` is the name split into words; `doc` is the type's doc text, first 600 characters.
- **Entry** (`kind: "entry"`), one for each of the 115 field-notes entries in `index.notes`: id is `note#entry`, such as `notes/variables-and-tokens.md#binding-strokeweight-binds-the-four-sides-…`.
  - `title`: the title, with backticks removed and camelCase split.
  - `apis`: the names on its APIs line, with dots replaced by spaces and camelCase split.
  - `body`: the body without its Live-probed, Probe and APIs lines, with links reduced to their text, backticks removed and camelCase split; first 1,500 characters.

Field boosts: `member` 4, `owner` 1.5, `doc` 1, `title` 3, `apis` 1.5, `body` 1. Prefix matching, fuzzy 0.2 and the stop-word list stay as they are. These are the settings that were evaluated. They were set once and not tuned.

**The prototype is the recipe.** A build that adds the same records in the same order, with the same fields and options, gives the same scores, so its numbers must match the prototype's exactly. If they don't, the build differs from the recipe: find the difference rather than moving a bar. Three details matter, because MiniSearch 7.2.0 scores by each field's average length:
- **Record order:** members first (in `searchRecords`' order), then types (in `index.types`' order), then entries (in `index.notes`' order). MiniSearch keeps that average as a running average over every record added so far, including records without the field, so another order gives other scores. Changing the order is a ranking change, measured like any other.
- **Empty versus missing fields.** A type's `owner`, and its `doc` when it has no doc text, are `""`, which counts as length 0. An entry's `apis` is `""` when it has no APIs line, and otherwise the line's text as it stands, even when that text is "none". Fields a kind doesn't have (an entry's `member`, a member's `title`) are left out, which MiniSearch skips.
- **Entry bodies:** only the Live-probed, Probe and APIs lines are dropped. Code fences, with only their backticks removed, and "Field-observed" lines stay. The text is cut to 1,500 characters before the camelCase split.

Deprecated members are still dropped. Types and entries are never deprecated.

### The question

Before searching, the question goes through the same camelCase split the index uses (`words()` in `src/search-options.ts`). Nothing else changes: no stemming, no unsplit copy.

### Ranking

`search()` runs one MiniSearch query and drops deprecated members. It keeps the 5 best-scoring members or types and the 2 best-scoring entries, then sorts those 7 together by score. If nothing matches, the answer says so, as today.

### What an answer shows

- A **member** prints as today: name and summary, then warnings, then linked field-notes entries and guide links, each printed once per answer.
- A **type** prints its name and a summary: the first doc line, by the same rules as a member's. If there's no doc line, it prints a type alias's definition, or "interface" and the name, cut to 100 characters **(my call)**. Then its linked field-notes entries.
- An **entry** prints as `field notes: <title>: <link>`, the same line that appears under results today, without the indent. Titles state the finding, so the title is the answer. **(My call:** earlier I suggested adding the first line of "What happens", but those lines start with how the probe was run, which costs context without answering.)
- **No repeats:** a linked entry that's already a result isn't printed again under a member or type.

What an agent reads, from the evaluation's index:

```
$ toko-atlas search strokeWeight setBoundVariable
field notes: Binding strokeWeight binds the four sides, and setBoundVariable('strokeWeight', null) doesn't unbind them: https://github.com/muloka/figma-plugin-field-notes/blob/v5.20.4/notes/variables-and-tokens.md#binding-strokeweight-binds-…
field notes: strokes = [] drops the variable bindings on the stroke weights: https://github.com/muloka/figma-plugin-field-notes/blob/v5.20.4/notes/variables-and-tokens.md#strokes---drops-…
MinimalStrokesMixin.strokeWeight  The thickness of the stroke, in pixels. This value must be non-negative and can be fractional.
MinimalStrokesMixin.strokeAlign  The alignment of the stroke with respect to the boundaries of the shape.
IndividualStrokesMixin.strokeTopWeight  Determines the top stroke weight on a rectangle node or frame-like node. …
…
```

The second entry is sometimes noise. For "development plugin reloads when its folder's files change on disk", the right entry is first, and the second is about moving style folders. A score floor for entries is left for a later pass.

### `--json`

Each result gets a `kind`: `"member"`, `"type"` or `"entry"`. Members keep today's fields. Types have the same fields as members, with `warnings` and `guides` always empty, so member and type results share one shape **(my call)**. The index has no guide links for types today (only members have them), and `lookup` shows none for types either, so adding them would be new work outside this design. Entries have `key`, `score`, `title` and `url`. This changes the shape of the array, which is why the release is 0.9.0.

### Usage log

`searchLogEntry` keeps logging `results` as a list of ids. Members are `Owner.member` as today, types are their name, and entries are `note#entry`, so each kind can be told apart without a new field **(my call)**.

### Wording

- **`atlas_search` description:** names field-notes entries and types along with API members, and says there are up to 7 results. It stays as short as today's.
- **Command-line help:** `search <question...>` becomes "API members, types and field-notes entries for a plain-language question".
- **No match:** "No API members match …" becomes "Nothing matches …".
- **README:** the `search` row, the paragraph about it, and the example.

### Tests and pass bars

The question sets moved from `docs/2026-12-14-stage-2-search-questions.json` into the test data, as `test/data/search-questions.json`. A new test runs every set and holds these bars, which are the prototype's numbers:

| Set | Bar (today's numbers) |
|---|---|
| Real | right first at least 10 of 13, seen at least 12 of 13 |
| Behaviour | right first at least 62 of 115, seen at least 103 of 115 |
| API | right answer in the results at least 20 of 30 |
| Test, API results only | right first at least 9 of 14, in the top three at least 13 of 14 (the existing test, applied to members and types only) |

- **"Seen"** counts what the text answer prints: results, plus the entries linked under member and type results. The test should build that list from the same function the text output uses, so the two can't drift apart.
- **When a field-notes bump lowers a bar,** the builder looks at which questions changed before lowering it, and says why in the commit message. A bar is never lowered to make a ranking change pass.
- **The six questions in part 3 of [#6](https://github.com/muloka/toko-atlas/issues/6)**, each checked against the API results (members and types), as the issue words them. An entry may come first by design. Two pass and become tests:
  - "get a variable by id": `VariablesAPI.getVariableByIdAsync` is in the top 5 (4th).
  - "create a component set from variants": `PluginAPI.combineAsVariants` stays 1st.

  Four fail and stay as `test.todo` for a later pass. In three of them, the answer opens with an entry that names the right API or the trap:
  - "bind a variable to a fill color": `VariablesAPI.setBoundVariableForPaint` must rank above `SceneNodeMixin.setBoundVariable`; it's 4th, below it in 2nd.
  - "bind a color variable to a drop shadow": `VariablesAPI.setBoundVariableForEffect` must be in the top 5.
  - "clear a variable binding on text": `BaseNonResizableTextMixin.setRangeBoundVariable` must be in the top 5.
  - "set font on part of a text node": `setRangeFontName` must be in the top 5. Nothing in the answer helps.
- **Other known misses** stay as `test.todo` too:
  - **The right API is in the answer, but not first:** "main component of an instance" (`getMainComponentAsync` 2nd, below the restricted `mainComponent`), "switch to another page" (`setCurrentPageAsync` 2nd, below `currentPage`) and "find node by id" (`getNodeByIdAsync` 4th).
  - **It isn't in the answer at all:** "add a link to text" (`setRangeHyperlink`).
- **Unit tests** cover:
  - a bare `getInstancesAsync` finds `ComponentNode.getInstancesAsync`;
  - results carry their kind;
  - an entry isn't printed twice;
  - how type and entry results print in text and `--json`;
  - the prebuilt index answers like a fresh one, as the existing test does, now with all three kinds.

### Size and speed

In the prototype, `data/search-index.json` grew from 364 KB to about 608 KB. Loading it took about 6 ms longer in one cold run. The command-line `search` takes about 83 ms today, 47 ms of it Node starting up, so expect around 90 ms. The builder measures both and puts the numbers in the build script's summary line, as it does today. A warm MCP search stays under a millisecond.

### Release

0.9.0, built in a jj workspace of its own on `main`, released with Louis's OK, on npm with a one-time code. A comment on #6 says part 5 (types) shipped. Parts 3 and 4 stay open, so the issue stays open.

## Calls to check

These are Claude's, not decided by Louis:
1. **2 entries per answer.** 3 found slightly more but adds reading.
2. **An entry prints its title and link only.**
3. **Types are search results.** A small gain, and cheap.
4. **The summary fallback for types** without a doc line, and **empty `warnings` and `guides` on type results** in `--json`.
5. **Log ids, not a new `kind` field,** in the usage log.
6. **Bars at today's numbers,** with the rule above for lowering them.
7. **The labels on the real questions** (appendix) are Claude's judgement.

## Left to the builder

- The test file's layout and names.
- The exact wording of the `atlas_search` description and the README example.
- The task order in the plan.

## Appendix: the 13 real questions and their labels

Any one of the listed answers counts as right.

| Question | Right answers |
|---|---|
| a color variable value that is another color variable at an opacity (composed color) | `VariableComposedColor`; entry "A composed colour's opacity applies only when its colour is fully opaque" |
| bind a paint again to the same variable keeps the colour | entries "Binding a stroke or fill again to the same variable keeps the colour passed in" and "Binding a shadow's colour again …"; `VariablesAPI.setBoundVariableForPaint` |
| strokeWeight setBoundVariable | `SceneNodeMixin.setBoundVariable`; entry "Binding strokeWeight binds the four sides, …" |
| does a remote library component have a parent, and can getNodeByIdAsync return it | `BaseNodeMixin.parent`, `PublishableMixin.remote`, `PluginAPI.getNodeByIdAsync` |
| currentpagechange event under dynamic-page, does it need loadAllPagesAsync | `PluginAPI.loadAllPagesAsync`, `PluginAPI.on`; entry "figma.on('documentchange') requires await figma.loadAllPagesAsync() first" |
| documentchange for a description edit, and descriptionMarkdown formatting | entries "documentchange reports … both description fields as description" and "documentationLinks takes at most one link, and descriptionMarkdown escapes …"; `PublishableMixin.descriptionMarkdown` |
| development plugin reloads when its folder's files change on disk | entry "Development plugins re-read manifest.json and their files on every run; …" |
| look up a FigJam table cell's text node by id with getNodeByIdAsync | `TableCellNode.text`, `TableNode.cellAt`, `PluginAPI.getNodeByIdAsync` |
| cannotApplySlotProperty | entry "A frame bound to a SLOT property becomes a slot, …"; `SceneNodeMixin.componentPropertyReferences` |
| getInstancesAsync | `ComponentNode.getInstancesAsync` |
| get all instances of a component | `ComponentNode.getInstancesAsync` |
| slot property min and max children settings on component property definition | entry "A SLOT property has no defaultValue, and its slotSettings limits are reported on instances but not enforced"; `SlotSettings` |
| check whether a page is loaded before reading its children | `PageNode.loadAsync`; entry "Reading children on a page the plugin hasn't loaded throws …" |

Of the 15 logged questions, two are left out: "plugin setTimeout slow when Figma window is in the background", which nothing in the typings or field notes answers, and a repeat of "get all instances of a component" asked from the command line.
