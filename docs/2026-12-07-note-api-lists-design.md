# field-notes entries list their APIs (#6 part 4)

Short design. Approved approach: (a), field-notes says which APIs each entry is about.

## Why

Atlas is used mostly by agents. `lookup` and `search` show a field-notes entry under every member that any code span in the
entry names, so an agent reading about `BuzzAPI.createInstance` gets the deleted-component entry, and `TimerAPI.start` gets
the font-segments entry. Under field-notes v5.9.1 the 93 entries make 489 links; their headings name only 114, and 28 entries
name no member in the heading at all.

A missed warning is worse than an extra one (Louis, 2026-12-07): the fix must never drop a link to a member an entry is about.

## Goals

- An entry links to the APIs it is about, and no others.
- The first case: v5.9.1's deleted-component entry links to `ComponentNode.createInstance` and `ChildrenMixin.appendChild`,
  not `BuzzAPI.createInstance`, `TableCellNode.parent` and the like.
- Entries can link to types, such as `VariableComposedColor`, and `lookup` shows a type's entries (#6 part 5, its second
  half).

## Non-goals

- Search indexing of types (#6 part 5, first half). It changes scores, so it stays with stage 2's ranking work.
- Ranking (#6 part 3).

## Approaches

- **(a) field-notes lists each entry's APIs. Chosen.** The list lives beside the note, is written by whoever probed the
  behaviour, can't drift from it, and costs Atlas nothing per release. It's a second agreed format between the repos, like
  `rules/lint-rules.json`.
- (b) Atlas keeps its own entry → APIs map, like `API_MAP`. No field-notes change, but Atlas would judge what each note is
  about, and every pin bump needs upkeep.
- Smarter matching alone was dropped: from `createInstance()` it can't tell `ComponentNode` from `BuzzAPI`.

## The format (field-notes owns and documents it)

One bullet per entry, beside "Live-probed" and "Probe":

```
- **APIs:** `ComponentNode.createInstance`, `ComponentNode.appendChild`, `figma.getNodeByIdAsync`
```

- Each item is a code span holding one of: `Type.member` (an inherited member is fine: `ComponentNode.appendChild` resolves
  to `ChildrenMixin.appendChild`), a `figma.…` chain, or a type name (`VariableComposedColor`). Names as in
  `@figma/plugin-typings`, no call parentheses.
- `- **APIs:** none` for an entry about no API (manifest fields, CORS, the iframe).
- What goes on it: the APIs whose behaviour the entry reports, and the APIs its safe pattern says to use instead. Not APIs
  used only to set up or observe the probe. The field-notes thread decides per entry.

## Atlas

- `parseNoteEntries` reads the bullet into the entry (`apis: string[] | "none"`), outside fenced code.
- Linking: with a list, the entry links exactly its resolved names (members through `resolveChain`, types by name). With
  `none`, nothing. Without the bullet, today's matching (`apiRefsInEntry`) still applies, so a missing line never drops
  links.
- Types: `TypeInfo` gains `notes?: NoteRef[]`; `lookup` and `formatLookup` show a type's entries the way they do a
  member's.
- Labels (Louis chose (b), 2026-12-07): field-notes v5.10.0 writes inherited members on the type the entry is about
  (`ComponentNode.remove`), while Atlas stores the link on the declaring type (`BaseNodeMixin.remove`, shared by 41
  types). The link stays there, so nothing is hidden from sibling types, and the entry is labelled with the type(s) it
  was written for: `field notes (ComponentNode): A deleted component still resolves…`. Hiding the entry unless the
  lookup goes through that type was rejected: a note written for `FrameNode.resize` would vanish from
  `ComponentNode.resize`.
- The pin moves to the field-notes release that adds the lists: v5.10.0 (a5e721f), which includes v5.9.1. All 350
  listed names resolve; 7 entries say `none`.

## Tests

- Every listed name in the pinned notes resolves to a member or a type (the build fails otherwise, naming the entry and
  the name).
- The deleted-component entry links to `ComponentNode.createInstance` and `ChildrenMixin.appendChild`, and not to
  `BuzzAPI.createInstance` or `TableCellNode.parent`.
- `lookup VariableComposedColor` shows the composed-colour entry.
- The font-segments entry no longer reaches `TimerAPI.start`.
- An entry without the bullet keeps today's links; one with `none` has none.
- The issue's examples (`fontName` without the `postMessage` note) pass, once field-notes' lists say so.

## Left to the builder

- Whether a resolution failure fails the build or only a test (the build is run by the tests either way).
- Output wording for a type's entries in `lookup`.
