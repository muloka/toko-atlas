// MiniSearch settings shared by the build (which prebuilds data/search-index.json) and search(), which loads it.
// MiniSearch.loadJSON needs the options the index was built with.
import type { Options } from "minisearch";
import type { ApiIndex } from "./index/types.ts";
import { entryKey } from "./notes.ts";
import type { ResultKind } from "./search.ts";

/**
 * A member or type has member, owner and doc; an entry has title, apis and body. A field an entry lacks is left out,
 * not set to "": the difference changes scores (see searchRecords).
 */
export interface SearchRecord {
  id: string;
  kind: ResultKind;
  deprecated: boolean;
  member?: string;
  owner?: string;
  doc?: string;
  title?: string;
  apis?: string;
  body?: string;
}

const STOP = new Set(["a", "an", "the", "to", "of", "in", "on", "for", "and", "or", "by", "from", "with", "is", "it", "this", "that", "be", "as", "at", "how", "do", "i", "can", "get", "set"]);

/** camelCase and PascalCase names split into words. The index and the question both go through it. */
export const words = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");

/** Markdown without backticks, and links without their targets. */
const clean = (s: string) => s.replace(/`/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");

export const SEARCH_OPTIONS: Options<SearchRecord> = {
  fields: ["member", "owner", "doc", "title", "apis", "body"],
  storeFields: ["deprecated", "kind"],
  processTerm: (term) => {
    const w = term.toLowerCase();
    return STOP.has(w) ? null : w;
  },
  searchOptions: { boost: { member: 4, owner: 1.5, doc: 1, title: 3, apis: 1.5, body: 1 }, prefix: true, fuzzy: 0.2 },
};

/**
 * One searchable record per member, then per type, then per field-notes entry. The order and the fields are the
 * reference prototype's (docs/2026-12-14-stage-2-search-prototype.mjs), and both are part of the recipe: MiniSearch
 * keeps each field's average length as a running average over every record added so far, so the same records added
 * in another order score differently, and a field set to "" counts as length 0 where a field left out is skipped.
 */
export function searchRecords(index: ApiIndex): SearchRecord[] {
  const members = Object.entries(index.decls).map(([key, d]): SearchRecord => {
    const dot = key.indexOf(".");
    return {
      id: key,
      kind: "member",
      member: words(key.slice(dot + 1)),
      owner: words(key.slice(0, dot)),
      doc: d.doc.slice(0, 600),
      deprecated: !!d.deprecated,
    };
  });
  // A type has no owner, and its doc may be empty: both are "", not left out.
  const types = Object.entries(index.types).map(
    ([name, t]): SearchRecord => ({ id: name, kind: "type", member: words(name), owner: "", doc: t.doc.slice(0, 600), deprecated: !!t.deprecated }),
  );
  // An entry's apis are its APIs line's names, as words; its body leaves out the Live-probed, Probe and APIs lines.
  const entries = index.notes.map(
    (n): SearchRecord => ({
      id: entryKey(n),
      kind: "entry",
      title: words(clean(n.title)),
      apis: (n.body.match(/\*\*APIs:\*\*\s*(.+)/)?.[1] ?? "")
        .replace(/`/g, "")
        .split(/,\s*/)
        .map((a) => words(a.replace(/\./g, " ")))
        .join(" "),
      body: words(
        clean(
          n.body
            .split("\n")
            .filter((l) => !/^\s*-\s*\*\*(Live-probed|Probe|APIs):\*\*/.test(l))
            .join("\n"),
        ).slice(0, 1500),
      ),
      deprecated: false,
    }),
  );
  return [...members, ...types, ...entries];
}
