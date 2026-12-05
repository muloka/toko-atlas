// MiniSearch settings shared by the build (which prebuilds data/search-index.json) and search(), which loads it.
// MiniSearch.loadJSON needs the options the index was built with. Unchanged from spike 00.
import type { Options } from "minisearch";
import type { ApiIndex } from "./index/types.ts";

export interface SearchRecord {
  id: string;
  member: string;
  owner: string;
  doc: string;
  deprecated: boolean;
}

const STOP = new Set(["a", "an", "the", "to", "of", "in", "on", "for", "and", "or", "by", "from", "with", "is", "it", "this", "that", "be", "as", "at", "how", "do", "i", "can", "get", "set"]);

/** camelCase and PascalCase names split into words. */
const words = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");

export const SEARCH_OPTIONS: Options<SearchRecord> = {
  fields: ["member", "owner", "doc"],
  storeFields: ["deprecated"],
  processTerm: (term) => {
    const w = term.toLowerCase();
    return STOP.has(w) ? null : w;
  },
  searchOptions: { boost: { member: 4, owner: 1.5, doc: 1 }, prefix: true, fuzzy: 0.2 },
};

/** One searchable record per declaration. */
export function searchRecords(index: ApiIndex): SearchRecord[] {
  return Object.entries(index.decls).map(([key, d]) => {
    const dot = key.indexOf(".");
    return {
      id: key,
      member: words(key.slice(dot + 1)),
      owner: words(key.slice(0, dot)),
      doc: d.doc.slice(0, 600),
      deprecated: !!d.deprecated,
    };
  });
}
