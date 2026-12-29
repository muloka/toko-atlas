// Stage 2's question sets (test/data/search-questions.json) as search tests with pass bars. The sets and the bars come
// from docs/2026-12-14-stage-2-search-design.md and its reference prototype.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { searchAnswer } from "../src/format.ts";
import { loadIndex } from "../src/index/load.ts";
import { entryKey, noteUrl } from "../src/notes.ts";
import { packageRoot } from "../src/paths.ts";
import { describeHits, search } from "../src/search.ts";

/** right: the acceptable answers, as Owner.member, a type name, or note#entry. */
interface Question {
  question: string;
  right: string[];
}
const SETS = ["real", "heldoutEntries", "heldoutApi", "repoTests"] as const;
const sets: Record<(typeof SETS)[number], Question[]> = JSON.parse(
  readFileSync(join(packageRoot(), "test", "data", "search-questions.json"), "utf8"),
);

const index = loadIndex();
const keyByUrl = new Map(index.notes.map((n) => [noteUrl(n.note, n.entry), entryKey(n)]));

/** The keys of what the answer prints, in order: each result, then the field-notes entries printed under it. */
function read(question: string): string[] {
  return searchAnswer(describeHits(index, search(question))).flatMap((b) => [b.result.key, ...b.notes.map((n) => keyByUrl.get(n.url)!)]);
}

const first = (q: Question) => q.right.includes(read(q.question)[0]!);
const seen = (q: Question) => read(q.question).some((k) => q.right.includes(k));
const inResults = (q: Question) => search(q.question).some((h) => q.right.includes(h.key));

/** How many questions of a set pass, reported either way, and held to the bar. */
function atLeast(t: TestContext, label: string, set: Question[], passes: (q: Question) => boolean, bar: number) {
  const n = set.filter(passes).length;
  t.diagnostic(`${label}: ${n}/${set.length}`);
  assert.ok(n >= bar, `${label}: ${n}/${set.length}, below the bar of ${bar}`);
}

test("every answer key in the question sets exists in the index", () => {
  const entries = new Set(index.notes.map(entryKey));
  const exists = (key: string) => Object.hasOwn(index.decls, key) || Object.hasOwn(index.types, key) || entries.has(key);
  const missing = SETS.flatMap((set) =>
    sets[set].flatMap((q) => q.right.filter((key) => !exists(key)).map((key) => `${set}: "${q.question}" → ${key}`)),
  );
  assert.deepEqual(missing, []);
});

// The bars are the reference prototype's numbers on 2026-12-14 (field-notes v5.20.4, typings 1.143.0). When a
// field-notes or typings bump lowers one, look at which questions changed before lowering it, and say why in the
// commit message. Never lower a bar to make a ranking change pass.
//
// field-notes v5.23.0 took "right first" for behaviour questions from 62 to 61: its new entry on ids that repeat across
// files comes before the node.clone() entry for "duplicated layers carry my plugin's stored id and collide with the
// originals". The right entry is now second.

test("real questions: right first at least 10 of 13, seen at least 13 of 13", (t) => {
  atLeast(t, "right first", sets.real, first, 10);
  atLeast(t, "seen", sets.real, seen, 13);
});

test("behaviour questions: right first at least 61 of 115, seen at least 103 of 115", (t) => {
  atLeast(t, "right first", sets.heldoutEntries, first, 61);
  atLeast(t, "seen", sets.heldoutEntries, seen, 103);
});

test("API questions: the right answer in the results at least 20 of 30", (t) => {
  atLeast(t, "in results", sets.heldoutApi, inResults, 20);
});

// #6 part 3: the questions it names, judged on members and types only. Two pass; the rest are to-dos.

const apiResults = (question: string) =>
  search(question)
    .filter((h) => h.kind !== "entry")
    .map((h) => h.key);

test("#6: get a variable by id has VariablesAPI.getVariableByIdAsync in the top 5", () => {
  const keys = apiResults("get a variable by id");
  assert.ok(keys.includes("VariablesAPI.getVariableByIdAsync"), keys.join(", "));
});

test("#6: create a component set from variants keeps PluginAPI.combineAsVariants first", () => {
  assert.equal(apiResults("create a component set from variants")[0], "PluginAPI.combineAsVariants");
});

test.todo("#6: bind a variable to a fill color: VariablesAPI.setBoundVariableForPaint above SceneNodeMixin.setBoundVariable");
test.todo("#6: bind a color variable to a drop shadow: VariablesAPI.setBoundVariableForEffect in the top 5");
test.todo("#6: clear a variable binding on text: BaseNonResizableTextMixin.setRangeBoundVariable in the top 5");
test.todo("#6: set font on part of a text node: setRangeFontName in the top 5");

// Other known misses: the right API is in the answer, but not where it should be.

test.todo("main component of an instance: InstanceNode.getMainComponentAsync first");
test.todo("switch to another page: PluginAPI.setCurrentPageAsync first");
test.todo("find node by id: PluginAPI.getNodeByIdAsync first");
test.todo("add a link to text: setRangeHyperlink in the top 5");
