// atlas_lookup: what the typings say about a name. Resolution follows spikes/00-index-prototype/lookup.mjs.
import { own, type ApiIndex, type Decl, type NoteEntry, type TypeInfo } from "./index/types.ts";

export type LookupResult =
  | { kind: "member"; query: string; key: string; via: string; decl: Decl; notes: NoteEntry[] }
  | { kind: "type"; query: string; name: string; info: TypeInfo }
  | { kind: "candidates"; query: string; keys: string[] }
  | { kind: "missing"; query: string; missingOn?: string; member?: string };

const lower = (s: string) => s.toLowerCase();

/** An exact name, or else the one that matches ignoring case. */
function findKey<T>(record: Record<string, T>, name: string): string | undefined {
  if (Object.hasOwn(record, name)) return name;
  return Object.keys(record).find((k) => lower(k) === lower(name));
}

function memberResult(index: ApiIndex, query: string, via: string, key: string): LookupResult {
  const decl = index.decls[key]!;
  const notes = (decl.notes ?? []).flatMap((ref) => index.notes.filter((n) => n.note === ref.note && n.entry === ref.entry));
  return { kind: "member", query, key, via, decl, notes };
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

/**
 * Resolves `figma.a.b` (walking through typed properties), `Type.member` (inherited members included), `Type`,
 * `someVar.member` (the declarations of `member`), a bare member name, and then any declaration containing the text.
 */
export function lookup(index: ApiIndex, query: string): LookupResult {
  const q = query.trim();
  const parts = q.split(".");
  const head = parts[0]!;

  const global = own<string>(index.globals, head);
  if (global !== undefined) {
    if (parts.length === 1) return { kind: "type", query: q, name: global, info: index.types[global]! };
    let cur = global;
    for (let i = 1; i < parts.length; i++) {
      const key = memberOn(index, cur, parts[i]!);
      if (key === undefined) return { kind: "missing", query: q, missingOn: cur, member: parts[i]! };
      if (i === parts.length - 1) return memberResult(index, q, cur, key);
      const next = index.decls[key]!.typeRef;
      if (next === undefined) return { kind: "missing", query: q };
      cur = next;
    }
  }

  const typeName = findKey(index.types, head);
  if (typeName !== undefined) {
    if (parts.length === 1) return { kind: "type", query: q, name: typeName, info: index.types[typeName]! };
    if (parts.length === 2) {
      const key = memberOn(index, typeName, parts[1]!);
      if (key !== undefined) return memberResult(index, q, typeName, key);
      return { kind: "missing", query: q, missingOn: typeName, member: parts[1]! };
    }
  }

  if (parts.length === 2 && typeName === undefined) return byName(index, q, parts[1]!);
  return byName(index, q, q);
}
