# Lookup first: exact names lead search (0.9.1)

*Written 2026-12-14. Louis decided that day: lookup-first ships in 0.9.1 on its own, it covers members and types, and it's built as a step after ranking (approach a below). Gemini 4 Neon reviewed the first draft the same day; its points are folded in below. Calls marked **(my call)** are Claude's, for Louis to check.*

*Step 1 changed the same day, after the build's final review: a word before a parenthetical, and every word of a snippet in backticks, had pulled up unrelated members. The numbers under Measured hold with the change.*

## Why

Search can't find some members by their own name. Its ignored-word list ("on", "a", "from", "to" …) applies to member names, so `figma.on`, `figma.ui.on`, `PageNode.on`, `RGBA.a` and five more have nothing left to match. A full name isn't always first either. In 0.9.0, 973 of 1,228 live members and 259 of 391 types come first among API results for their own name.

`lookup` already resolves these names exactly, and search should agree with it. Agents often put code names in their questions: 6 of the 14 different search questions in the usage log contain a name `lookup` resolves.

## Goals

- A code name in a question that `lookup` resolves to exactly one member or type is the first API result.
- A deprecated member's name brings its replacement first, such as `figma.getNodeById` → `PluginAPI.getNodeByIdAsync`.
- Every pass bar from stage 2 holds.

## Non-goals

- **Names that match several members,** such as `node.on` (6) or `setBoundVariable` (2). They're ranked as today.
- **Plain-language event questions,** such as "listen for selection changes". The event names live only in `on`'s signatures; that's a separate change.
- #6 part 3's open questions, synonyms, and British spellings.

## Anti-goals

- **A field-notes entry that led the answer must still lead it.** For a question like "figma.getNodeById returns null", the entry that explains the problem is the better first line.
- **No false promotions from words that only look like code.** `console.error` or `response.status` must not pull up an unrelated Figma API.
- No slower startup for `lookup` or `check`, and no change to the usage log's format.

## Approaches

- **a) Lookup after ranking (chosen).** Search ranks as today. Then each code name in the question that `lookup` resolves to one member or type moves to the front of the API results. It's one small step that reuses `lookup`'s resolver, including `figma.ui` → `UIAPI`. The cost: the ranking prototype is no longer the whole recipe. The tests cover the combined result.
- **b) Exact names inside the search index.** Index the name again, keeping the ignored words, and boost exact matches. Rejected: the closest test found 5 of 9, dropped behaviour questions below their bar, and can't resolve `figma.ui`.
- **c) Answer like lookup when the whole question is a name.** Rejected: 5 of the 6 real questions it would apply to have the name inside a sentence.

## How it works

### 1. Find the code names in the question, in the order they appear **(my call)**

- **Inside backticks,** a span that is one name counts whole, such as `` `from` ``. A longer span, such as a pasted snippet, is read like the rest of the question, so `` `await figma.loadAllPagesAsync()` `` gives `figma.loadAllPagesAsync`.
- **Outside backticks,** a name counts when it is any of these:
  - a dotted name, with `?.` and `[…]` allowed, read without any call. For example `figma.ui.on`, `selection[0].fills`, or `figma.on('run')` read as `figma.on`;
  - a word with a case change inside it, such as `getNodeById` or `FontName`;
  - a word directly followed by `(`, such as `flatten()`. A word before a parenthetical, as in "spacing (gap)", doesn't count;
  - an all-capitals word that is exactly a type's name, such as `RGBA` or `UIAPI`;
  - the whole question, when it's one word, ignoring trailing punctuation, such as "RGBA?".
- A plain word in a sentence never counts, even capitalised. "Variable binding on text" doesn't pull up the `Variable` type.

### 2. Resolve each name with `lookup`

`lookup` has two fallbacks that search must not inherit, so two guards come first:

- **A dotted name that doesn't start with `figma` or a type name** counts only when its last part has a case change inside it. Otherwise `lookup` falls back to any member with that last name: `console.error` gives `NotificationOptions.error`, and `node.bounds` gives `ViewportAPI.bounds`. With the guard, `instance.mainComponent` still counts.
- **A type counts only when it's written in its exact case.** `lookup` matches type names regardless of case, so a lowercase `fontName` would otherwise bring up the `FontName` type.

What `lookup` returns decides what counts:

| `lookup` returns | Counts as |
|---|---|
| One member | That member |
| A deprecated member with a replacement | The replacement |
| A deprecated member without a replacement | Nothing (search leaves deprecated members out) |
| One type | That type |
| Several matches, or none | Nothing |

A name that comes up twice counts once.

### 3. Place them **(my call)**

Start from 0.9.0's answer.
- **The named results take over its API places,** from the first onward, in question order. The ranked API results move down, and any past the limit of 5 drop off.
- **Entries keep their places,** so an entry that led still leads.
- **If there are more named results than API places, or no API places at all,** the extra ones go at the end.
- **The API limit caps the named results too.** At most `limits.api` are named, and none when the limit is 0.

### 4. Scores **(my call)**

Every result keeps its own score. A named result that the ranking didn't find has score 0. In `--json`, a named result also has `named: true`. So the list is in the answer's order, not strictly by score. A made-up score would hide that.

## Measured

A scratch run on 0.9.0's index, with the rules above:
- **The nine names:** all 9 come first among API results.
- **Full names:** all 1,228 members by `Owner.member` and all 391 types by exact name come first.
- **Pass bars:** every bar holds, and the real-question "seen" count goes from 12 to 13.
- **First items:** across all 172 test questions, only one changes. "setSharedPluginData namespace rules" now leads with `PluginDataMixin.setSharedPluginData` instead of `FindAllCriteria.sharedPluginData`.

## What changes for users

- **`--json`:** a named result has `named: true`. Nothing else changes, in `--json`, the help text or `atlas_search`'s description.
- **README:** a sentence in the `search` paragraph: a name that `lookup` resolves comes first among API results, and `--json` marks it `named`.
- **Usage log:** no change.
- **Version:** 0.9.1.

## Tests

- **The nine code forms** each come first among API results: `figma.on`, `figma.ui.on`, `figma.codegen.on`, `figma.parameters.on`, `figma.devResources.on`, `PageNode.on`, `RGBA.a`, `GridTrackReorderEntry.from` and `GridTrackReorderEntry.to`.
- **Every full name:** every live member's `Owner.member` and every type's name comes first among API results. That's about 1,600 searches.
- **Promoted:**
  - `figma.getNodeById` → `PluginAPI.getNodeByIdAsync`;
  - "RGBA color format" → `RGBA`;
  - "why does flatten() destroy input nodes" → `PluginAPI.flatten`;
  - "my figma.on('run') handler never fires" → `PluginAPI.on`;
  - `` `await figma.loadAllPagesAsync()` `` → `PluginAPI.loadAllPagesAsync`.
- **Not promoted:**
  - "console.error in code.js", "fetch response.status in plugin" and "node.bounds vs absoluteBoundingBox" don't name `error`, `status` or `bounds` members;
  - "fontName returns figma.mixed" doesn't name the `FontName` type;
  - "Variable binding on text" names nothing;
  - `node.on` names nothing.
- **Order:**
  - "figma.on and figma.off" names both, in that order;
  - "figma.getNodeById vs figma.getNodeByIdAsync" names `getNodeByIdAsync` once;
  - "surrogate `from`" keeps its entry first and adds `GridTrackReorderEntry.from` after it;
  - with `{ api: 0 }`, nothing is named.
- **Entries:** an entry that led still leads, such as "my figma.on('run') handler never fires". "hot reload" is unchanged.
- **`--json`:** a named result has `named: true`, and other results don't have the field.
- **Bars:** the stage 2 bars hold. The real-question "seen" bar rises from 12 to 13, since bars only go up.

## Left to the builder

- Where the step lives in `src/search.ts`, and how `search()` gets the API index. The CLI and MCP server already load it before searching.
- How the prebuilt-versus-fresh index test treats the new step.
- Exact test names, and how to keep the ~1,600-search test fast.
