import MiniSearch from "minisearch";
import { loadSearchIndex } from "./index/load.ts";
import { SEARCH_OPTIONS, type SearchRecord } from "./search-options.ts";

export interface SearchHit {
  /** The declaration, as Owner.member. */
  key: string;
  score: number;
}

let engine: MiniSearch<SearchRecord> | undefined;

/** API members for a plain-language question, best first, deprecated ones left out. */
export function search(question: string, limit = 5): SearchHit[] {
  engine ??= MiniSearch.loadJSON<SearchRecord>(loadSearchIndex(), SEARCH_OPTIONS);
  return engine
    .search(question)
    .filter((h) => !h.deprecated)
    .slice(0, limit)
    .map((h) => ({ key: h.id as string, score: h.score }));
}
