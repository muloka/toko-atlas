// The reference prototype for docs/2026-12-14-stage-2-search-design.md: the exact index, query and ranking the
// design's numbers and pass bars come from. A build that adds the same records in the same order, with the same
// fields and options, gives the same scores, so its numbers should match these exactly.
//
// Run from the repo root after `npm run build`, with the usage log off:
//   env -u TOKO_ATLAS_LOG node docs/2026-12-14-stage-2-search-prototype.mjs
// It only reads data/api-index.json, the questions file beside it, and notesFor from dist/src/notes.js. It has its
// own copy of the member records, so it keeps giving the design's numbers while stage 2 changes src/. The shipped
// (0.8.2) numbers in the design doc came from an earlier run of it against 0.8.2's search().
import { readFileSync } from "node:fs";
import MiniSearch from "minisearch";

const ROOT = new URL("..", import.meta.url);
const index = JSON.parse(readFileSync(new URL("data/api-index.json", ROOT), "utf8"));
const Q = JSON.parse(readFileSync(new URL("2026-12-14-stage-2-search-questions.json", import.meta.url), "utf8"));
const { notesFor } = await import(new URL("dist/src/notes.js", ROOT));

// ---------- records ----------
// Order matters. MiniSearch 7.2.0 keeps each field's average length as a running average over every record added
// so far, including records without that field, so adding the same records in another order changes scores.
// The order here is: members (searchRecords' order), then types (index.types' order), then entries (index.notes').
// A field set to "" counts as length 0 in that average; a field left out (undefined) is skipped. Both happen below
// and both are part of the recipe.
const words = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
const clean = (s) => s.replace(/`/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
const entryKey = (n) => `${n.note}#${n.entry}`;

// Members: exactly as 0.8.2's searchRecords builds them (member, owner, doc), plus kind. No title, apis or body.
const members = Object.entries(index.decls).map(([key, d]) => {
  const dot = key.indexOf(".");
  return { id: key, member: words(key.slice(dot + 1)), owner: words(key.slice(0, dot)), doc: d.doc.slice(0, 600), deprecated: !!d.deprecated, kind: "member" };
});
// Types: id is the type name. owner is "" and doc is "" when the type has no doc text.
const types = Object.entries(index.types).map(([name, t]) => ({
  id: name,
  member: words(name),
  owner: "",
  doc: (t.doc ?? "").slice(0, 600),
  deprecated: false,
  kind: "type",
}));
// Entries: id is note#entry. No member, owner or doc.
// - title: backticks and link targets removed, camelCase split.
// - apis: the text after "**APIs:**" taken verbatim ("" when there's no APIs line), backticks removed, split on
//   commas, dots replaced by spaces, camelCase split.
// - body: drop the "- **Live-probed:**", "- **Probe:**" and "- **APIs:**" lines (other lines, code fences and
//   "Field-observed" lines stay), remove backticks and link targets, cut to 1,500 characters, then split camelCase.
const entries = index.notes.map((n) => ({
  id: entryKey(n),
  title: words(clean(n.title)),
  apis: (n.body.match(/\*\*APIs:\*\*\s*(.+)/)?.[1] ?? "").replace(/`/g, "").split(/,\s*/).map((a) => words(a.replace(/\./g, " "))).join(" "),
  body: words(clean(n.body.split("\n").filter((l) => !/^\s*-\s*\*\*(Live-probed|Probe|APIs):\*\*/.test(l)).join("\n")).slice(0, 1500)),
  deprecated: false,
  kind: "entry",
}));
const records = [...members, ...types, ...entries];
const kindOf = new Map(records.map((r) => [r.id, r.kind]));

// ---------- options: the shipped ones, with three new fields and kind stored ----------
const STOP = new Set(["a", "an", "the", "to", "of", "in", "on", "for", "and", "or", "by", "from", "with", "is", "it", "this", "that", "be", "as", "at", "how", "do", "i", "can", "get", "set"]);
const ms = new MiniSearch({
  fields: ["member", "owner", "doc", "title", "apis", "body"],
  storeFields: ["deprecated", "kind"],
  processTerm: (t) => { const w = t.toLowerCase(); return STOP.has(w) ? null : w; },
  searchOptions: { boost: { member: 4, owner: 1.5, doc: 1, title: 3, apis: 1.5, body: 1 }, prefix: true, fuzzy: 0.2 },
});
ms.addAll(records);

// ---------- search: split the question, one query, 5 members or types and 2 entries, sorted by score ----------
function search(question) {
  const hits = ms.search(words(question)).filter((h) => !h.deprecated);
  const api = hits.filter((h) => h.kind !== "entry").slice(0, 5);
  const notes = hits.filter((h) => h.kind === "entry").slice(0, 2);
  return { api: api.map((h) => h.id), all: [...api, ...notes].sort((a, b) => b.score - a.score).map((h) => h.id) };
}

// ---------- what the agent reads ----------
// Each result, then the entries linked to it that haven't printed yet. With trim (the design), an entry that is
// itself a result isn't printed again under a member or type. Shipped search doesn't trim.
function reading(results, trim) {
  const out = [], printed = new Set(trim ? results : []);
  for (const id of results) {
    out.push(id);
    const kind = kindOf.get(id);
    const holder = kind === "type" ? index.types[id] : kind === "member" ? index.decls[id] : null;
    for (const n of holder ? notesFor(index, holder) : []) {
      const key = entryKey(n);
      if (!printed.has(key)) { out.push(key); printed.add(key); }
    }
  }
  return out;
}

// ---------- scores ----------
const VARIANTS = {
  design: { all: (q) => search(q).all, api: (q) => search(q).api, trim: true },
};
const frac = (n, d) => `${n}/${d} (${Math.round((100 * n) / d)}%)`;
for (const [name, v] of Object.entries(VARIANTS)) {
  const line = [];
  for (const [label, set] of [["real", Q.real], ["behaviour", Q.heldoutEntries]]) {
    let first = 0, seen = 0;
    for (const { question, right } of set) {
      const r = reading(v.all(question), v.trim);
      if (right.includes(r[0])) first++;
      if (r.some((x) => right.includes(x))) seen++;
    }
    line.push(`${label}: right first ${frac(first, set.length)}, seen ${frac(seen, set.length)}`);
  }
  const api = Q.heldoutApi.filter((a) => a.right.length);
  let inResults = 0, apiFirst = 0;
  for (const { question, right } of api) { const r = v.all(question); if (r.some((x) => right.includes(x))) inResults++; if (right.includes(r[0])) apiFirst++; }
  line.push(`API: in results ${frac(inResults, api.length)}, right first ${frac(apiFirst, api.length)}`);
  let t1 = 0, t3 = 0, whole1 = 0;
  for (const { question, right } of Q.repoTests) {
    const i = v.api(question).findIndex((x) => right.includes(x));
    if (i === 0) t1++;
    if (i >= 0 && i < 3) t3++;
    if (right.includes(v.all(question)[0])) whole1++;
  }
  line.push(`test set, API results only: right first ${t1}/14, top three ${t3}/14; whole list right first ${whole1}/14`);
  console.log(`== ${name}\n  ${line.join("\n  ")}`);
}
console.log(`\nsearch index: ${Math.round(JSON.stringify(ms).length / 1024)} KB serialized`);
