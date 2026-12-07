import MiniSearch from "minisearch";
import { API_MAP } from "./api-map.ts";
import { guideUrl } from "./guide-map.ts";
import { loadSearchIndex } from "./index/load.ts";
import type { ApiIndex, Decl } from "./index/types.ts";
import { notesFor, noteUrl } from "./notes.ts";
import { SEARCH_OPTIONS, type SearchRecord } from "./search-options.ts";

export interface SearchHit {
  /** The declaration, as Owner.member. */
  key: string;
  score: number;
}

/** A hit with what an agent should see before picking it. */
export interface SearchResult extends SearchHit {
  summary: string;
  /** Traps on this API, worded as the "!" lines print them. */
  warnings: string[];
  /** Linked field-notes entries, title without backticks; `on` names the types an entry was written for. */
  notes: { title: string; url: string; on?: string[] }[];
  /** Guide page URLs, from the typings and GUIDE_MAP. */
  guides: string[];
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

const MAX_SUMMARY = 100;

/**
 * The first doc line that says what the member does: not a "Note: This API is only available in …" line, and not a
 * tag such as @remarks. Without one, the first signature. At most 100 characters.
 */
export function summaryLine(decl: Decl): string {
  const line =
    decl.doc
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith("Note:") && !l.startsWith("@")) ??
    decl.signatures[0]?.text ??
    "";
  return line.length > MAX_SUMMARY ? line.slice(0, MAX_SUMMARY - 1) + "…" : line;
}

function warningsFor(key: string, decl: Decl): string[] {
  const rules = Object.entries(API_MAP).flatMap(([rule, entries]) =>
    entries
      .filter((e) => e.api === key)
      .map((e) => `field-notes rule ${rule} is about this API${e.replacement ? `; its fix uses ${e.replacement}` : ""}`),
  );
  const overloads = decl.signatures.filter((s) => s.throwsUnderDynamicPage).map((s) => `an overload throws under dynamic-page: ${s.text}`);
  const pages = decl.needsLoadAllPages ? ["needs await figma.loadAllPagesAsync() first under dynamic-page"] : [];
  return [...rules, ...overloads, ...pages];
}

/** Each hit's summary, warnings and field-notes entries. */
export function describeHits(index: ApiIndex, hits: SearchHit[]): SearchResult[] {
  return hits.map((h) => {
    const decl = index.decls[h.key]!;
    const notes = notesFor(index, decl).map((n) => ({
      title: n.title.replaceAll("`", ""),
      url: noteUrl(n.note, n.entry),
      ...(n.on ? { on: n.on } : {}),
    }));
    return { ...h, summary: summaryLine(decl), warnings: warningsFor(h.key, decl), notes, guides: (decl.guides ?? []).map(guideUrl) };
  });
}
