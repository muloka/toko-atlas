// atlas_lookup: what the typings say about a name. Resolution follows spikes/00-index-prototype/lookup.mjs.
import { own, type ApiIndex, type Decl, type NoteEntry, type TypeInfo } from "./index/types.ts";
import { guideUrl } from "./guide-map.ts";
import { notesFor, type LinkedNote } from "./notes.ts";

export type LookupResult =
  | { kind: "member"; query: string; key: string; via: string; decl: Decl; notes: LinkedNote[]; guides: string[] }
  | { kind: "type"; query: string; name: string; info: TypeInfo; notes: NoteEntry[] }
  | { kind: "candidates"; query: string; keys: string[] }
  | { kind: "missing"; query: string; missingOn?: string; member?: string };

const lower = (s: string) => s.toLowerCase();

/** An exact name, or else the one that matches ignoring case. */
function findKey<T>(record: Record<string, T>, name: string): string | undefined {
  if (Object.hasOwn(record, name)) return name;
  return Object.keys(record).find((k) => lower(k) === lower(name));
}

function memberResult(index: ApiIndex, query: string, via: string, key: string): LookupResult {
  // The index keeps guides as slugs; the result carries them once, as URLs.
  const { guides = [], ...decl } = index.decls[key]!;
  return { kind: "member", query, key, via, decl, notes: notesFor(index, decl), guides: guides.map(guideUrl) };
}

function typeResult(index: ApiIndex, query: string, name: string): LookupResult {
  const info = index.types[name]!;
  return { kind: "type", query, name, info, notes: notesFor(index, info) };
}

/** The member's declaration key on an interface (inherited members included), or undefined. */
function memberOn(index: ApiIndex, typeName: string, member: string): string | undefined {
  const type = own(index.types, typeName);
  if (!type || type.kind !== "interface") return undefined;
  const name = findKey(type.members, member);
  return name === undefined ? undefined : `${type.members[name]}.${name}`;
}

/** Declarations of a member name, or of names containing the text. */
function byName(index: ApiIndex, query: string, text: string): LookupResult {
  const keys = Object.keys(index.decls);
  const exact = keys.filter((k) => lower(k.slice(k.indexOf(".") + 1)) === lower(text));
  if (exact.length === 1) return memberResult(index, query, exact[0]!.split(".")[0]!, exact[0]!);
  const hits = exact.length ? exact : keys.filter((k) => lower(k).includes(lower(text)));
  return hits.length ? { kind: "candidates", query, keys: hits } : { kind: "missing", query };
}

/** A query as code would write it, reduced to a dotted name: calls, index access, `?.` and `!` dropped. */
function normalize(query: string): string {
  let s = query.trim().replace(/;+$/, "").replace(/\s+/g, "");
  for (let prev = ""; prev !== s; ) {
    prev = s;
    s = s.replace(/\([^()]*\)/g, "").replace(/\[[^[\]]*\]/g, "");
  }
  return s.replace(/\?\./g, ".").replaceAll("!", "").replace(/\.+$/, "");
}

/** Walks `rest` from a type through typed properties. Past a member without a plain type, falls back to the last name. */
function walk(index: ApiIndex, query: string, start: string, rest: string[]): LookupResult {
  let cur = start;
  for (let i = 0; i < rest.length; i++) {
    const key = memberOn(index, cur, rest[i]!);
    if (key === undefined) return { kind: "missing", query, missingOn: cur, member: rest[i]! };
    if (i === rest.length - 1) return memberResult(index, query, cur, key);
    const next = index.decls[key]!.typeRef;
    if (next === undefined) return byName(index, query, rest[rest.length - 1]!);
    cur = next;
  }
  return { kind: "missing", query };
}

/**
 * Resolves `figma.a.b` (walking through typed properties), `Type.member` (inherited members included), `Type`,
 * `someVar.member` (the declarations of `member`), a bare member name, and then any declaration containing the text.
 * Code-style queries work too: `figma.loadFontAsync()`, `figma.variables?.x`, `selection[0].fills`.
 */
export function lookup(index: ApiIndex, query: string): LookupResult {
  const q = query.trim();
  const parts = normalize(q).split(".");
  const head = parts[0]!;

  const global = own<string>(index.globals, head);
  if (global !== undefined) {
    if (parts.length === 1) return typeResult(index, q, global);
    return walk(index, q, global, parts.slice(1));
  }

  const typeName = findKey(index.types, head);
  if (typeName !== undefined) {
    if (parts.length === 1) return typeResult(index, q, typeName);
    return walk(index, q, typeName, parts.slice(1));
  }

  if (parts.length >= 2) return byName(index, q, parts[parts.length - 1]!);
  return byName(index, q, head);
}
