import MiniSearch from "minisearch";
import { API_MAP } from "./api-map.ts";
import { guideUrl } from "./guide-map.ts";
import { loadIndex, loadSearchIndex } from "./index/load.ts";
import type { ApiIndex, Decl, NoteRef, TypeInfo } from "./index/types.ts";
import { entryKey, notesFor, noteUrl } from "./notes.ts";
import { namedFirst } from "./search-names.ts";
import { SEARCH_OPTIONS, words, type SearchRecord } from "./search-options.ts";

/** What a result is: an API member, a type, or a field-notes entry. */
export type ResultKind = "member" | "type" | "entry";

export interface SearchHit {
  /** A member as Owner.member, a type by its name, an entry as note#entry. */
  key: string;
  kind: ResultKind;
  score: number;
  /** Set only on a result the question names in code (see search-names.ts). */
  named?: true;
}

/** A field-notes entry linked to a result, title without backticks; `on` names the types it was written for. */
export interface ResultNote {
  title: string;
  url: string;
  on?: string[];
}

/** A member or type, with what an agent should see before picking it. */
export interface ApiResult extends SearchHit {
  kind: "member" | "type";
  summary: string;
  /** Traps on this API, worded as the "!" lines print them. Always empty on a type. */
  warnings: string[];
  notes: ResultNote[];
  /** Guide page URLs, from the typings and GUIDE_MAP. Always empty on a type. */
  guides: string[];
}

/** A field-notes entry as a result: its title, without backticks, and its link. */
export interface EntryResult extends SearchHit {
  kind: "entry";
  title: string;
  url: string;
}

export type SearchResult = ApiResult | EntryResult;

/** How many results to keep: members and types together (default 5), and field-notes entries (default 2). */
export interface SearchLimits {
  api?: number;
  entries?: number;
}

/**
 * Members, types and field-notes entries for a plain-language question, from one query: deprecated ones left out,
 * the best members or types and the best entries kept, then all of them sorted by score, best first.
 */
export function searchWith(engine: MiniSearch<SearchRecord>, question: string, { api = 5, entries = 2 }: SearchLimits = {}): SearchHit[] {
  const hits = engine.search(words(question)).filter((h) => !h.deprecated);
  const kept = [...hits.filter((h) => h.kind !== "entry").slice(0, api), ...hits.filter((h) => h.kind === "entry").slice(0, entries)];
  return kept.sort((a, b) => b.score - a.score).map((h) => ({ key: h.id as string, kind: h.kind as ResultKind, score: h.score }));
}

let engine: MiniSearch<SearchRecord> | undefined;

/** searchWith on the prebuilt index, loaded on first use; then what the question names in code comes first. */
export function search(question: string, limits?: SearchLimits): SearchHit[] {
  engine ??= MiniSearch.loadJSON<SearchRecord>(loadSearchIndex(), SEARCH_OPTIONS);
  return namedFirst(loadIndex(), question, searchWith(engine, question, limits), limits?.api ?? 5);
}

const MAX_SUMMARY = 100;

/** The first doc line that says what a thing is: not a "Note: This API is only available in …" line, and not a tag. */
function docLine(doc: string): string | undefined {
  return doc
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith("Note:") && !l.startsWith("@"));
}

const shorten = (line: string) => (line.length > MAX_SUMMARY ? line.slice(0, MAX_SUMMARY - 1) + "…" : line);

/** A member's first doc line (see docLine); without one, its first signature. At most 100 characters. */
export function summaryLine(decl: Decl): string {
  return shorten(docLine(decl.doc) ?? decl.signatures[0]?.text ?? "");
}

/**
 * A type's first doc line (see docLine); without one, a type alias's definition; without that, "interface Name" or
 * "type Name". At most 100 characters.
 */
export function typeSummary(name: string, info: TypeInfo): string {
  const definition = info.kind === "type" ? info.definition : undefined;
  return shorten(docLine(info.doc) ?? (definition || `${info.kind} ${name}`));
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

function resultNotes(index: ApiIndex, holder: { notes?: NoteRef[] }): ResultNote[] {
  return notesFor(index, holder).map((n) => ({
    title: n.title.replaceAll("`", ""),
    url: noteUrl(n.note, n.entry),
    ...(n.on ? { on: n.on } : {}),
  }));
}

/** Each hit described: a member's summary, warnings, entries and guides; a type's summary and entries; an entry's title and link. */
export function describeHits(index: ApiIndex, hits: SearchHit[]): SearchResult[] {
  return hits.map((h): SearchResult => {
    switch (h.kind) {
      case "member": {
        const decl = index.decls[h.key]!;
        const guides = (decl.guides ?? []).map(guideUrl);
        return { ...h, kind: h.kind, summary: summaryLine(decl), warnings: warningsFor(h.key, decl), notes: resultNotes(index, decl), guides };
      }
      case "type": {
        const info = index.types[h.key]!;
        return { ...h, kind: h.kind, summary: typeSummary(h.key, info), warnings: [], notes: resultNotes(index, info), guides: [] };
      }
      case "entry": {
        const n = index.notes.find((e) => entryKey(e) === h.key)!;
        return { ...h, kind: h.kind, title: n.title.replaceAll("`", ""), url: noteUrl(n.note, n.entry) };
      }
    }
  });
}
