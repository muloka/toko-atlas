// Field-notes entries (### headings in notes/*.md) and the APIs they mention.
import { readConfig } from "./config.ts";
import { resolveChain } from "./index/resolve.ts";
import { own, type ApiIndex, type NoteEntry, type NoteRef } from "./index/types.ts";

/**
 * GitHub's heading anchor, as field-notes' github_slug computes it: lowercase, keep letters, digits, _, - and spaces,
 * spaces to "-". `seen` counts earlier anchors in the same file, for the -1, -2 suffixes.
 */
export function slugify(heading: string, seen: Map<string, number>): string {
  const base = heading.trim().toLowerCase().replace(/[^\p{L}\p{N}_\- ]/gu, "").replaceAll(" ", "-");
  const count = seen.get(base) ?? 0;
  seen.set(base, count + 1);
  return count === 0 ? base : `${base}-${count}`;
}

const HEADING = /^(#{1,6}) (.*)$/;
const APIS_LINE = /^[ \t]*- \*\*APIs:\*\*(.*)$/;

/** A field-notes entry Atlas can't read: a malformed APIs line, or a listed name the typings don't have. */
export class NoteFormatError extends Error {}

/** A code span's name without a trailing call: `figma.loadFontAsync(font)` → `figma.loadFontAsync`. */
function withoutCall(span: string): string {
  const text = span.trim();
  const paren = text.indexOf("(");
  return paren === -1 ? text : text.slice(0, paren);
}

/** The value of an entry's `- **APIs:**` line: "none", or the names in its code spans. */
function parseApisLine(where: string, value: string): string[] | "none" {
  if (/^none$/i.test(value.trim())) return "none";
  const names = [...value.matchAll(CODE_SPAN)].map(([, span]) => withoutCall(span!));
  if (!names.length) throw new NoteFormatError(`${where}: the APIs line lists no code spans and isn't "none"`);
  return names;
}

/**
 * The ### entries of a note, outside code fences. Each body runs to the next ### or ## heading. An entry's
 * `- **APIs:**` line, outside fences, sets `apis`; the line stays in the body.
 */
export function parseNoteEntries(note: string, markdown: string): NoteEntry[] {
  const entries: NoteEntry[] = [];
  const seen = new Map<string, number>();
  let fence: string | null = null;
  let current: { title: string; entry: string; lines: string[]; apis?: string[] | "none" } | null = null;
  const finish = () => {
    if (current) {
      const { entry, title, lines, apis } = current;
      entries.push({ note, entry, title, body: lines.join("\n").trim(), ...(apis ? { apis } : {}) });
    }
    current = null;
  };
  for (const line of markdown.split(/\r?\n/)) {
    const stripped = line.trimStart();
    if (fence === null && (stripped.startsWith("```") || stripped.startsWith("~~~"))) {
      fence = stripped.slice(0, 3);
    } else if (fence !== null) {
      if (stripped.startsWith(fence)) fence = null;
    } else {
      const m = HEADING.exec(line);
      if (m) {
        const slug = slugify(m[2]!, seen);
        const level = m[1]!.length;
        if (level <= 3) finish();
        if (level === 3) {
          current = { title: m[2]!, entry: slug, lines: [] };
          continue;
        }
      }
      const apisLine = current && APIS_LINE.exec(line);
      if (current && apisLine) {
        const where = `${note}#${current.entry}`;
        if (current.apis) throw new NoteFormatError(`${where}: more than one APIs line`);
        current.apis = parseApisLine(where, apisLine[1]!);
      }
    }
    current?.lines.push(line);
  }
  finish();
  return entries;
}

const CODE_SPAN = /`([^`\n]+)`/g;
const FENCED = /^[ \t]*(```|~~~)[^\n]*\n[\s\S]*?^[ \t]*\1[^\n]*$/gm;
const CHAIN = /^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*$/;
const MAX_OWNERS = 5;
// Notes use these in example code, never as their subject, so linking them would only add noise to lookups.
const NEVER_LINKED = new Set(["name", "id", "type"]);

const ownersCache = new WeakMap<ApiIndex, Map<string, string[]>>();
function declsByMember(index: ApiIndex): Map<string, string[]> {
  let map = ownersCache.get(index);
  if (!map) {
    map = new Map();
    for (const key of Object.keys(index.decls)) {
      const member = key.slice(key.indexOf(".") + 1);
      map.set(member, [...(map.get(member) ?? []), key]);
    }
    ownersCache.set(index, map);
  }
  return map;
}

/**
 * The declarations an entry's inline code spans mention:
 * - `figma.a.b` chains and `Type.member`, resolved through the index;
 * - `receiver.member` with any other receiver, and a bare `member`, link every declaration of that member,
 *   unless more than 5 types declare it.
 * `name`, `id` and `type` never link, even at the end of a full chain such as `figma.currentPage.name`.
 * A trailing call, `(…)`, is dropped first. Fenced code blocks don't count.
 */
export function apiRefsInEntry(body: string, index: ApiIndex): string[] {
  const refs = new Set<string>();
  const byMember = declsByMember(index);
  for (const [, span] of body.replace(FENCED, "").matchAll(CODE_SPAN)) {
    const text = withoutCall(span!);
    if (!CHAIN.test(text)) continue;
    const parts = text.split(".");
    if (NEVER_LINKED.has(parts[parts.length - 1]!)) continue;
    if (parts.length > 1) {
      const hit = resolveChain(index, parts);
      if (hit && "key" in hit) {
        refs.add(hit.key);
        continue;
      }
      if (parts[0] === "figma" || Object.hasOwn(index.types, parts[0]!)) continue;
      if (parts.length > 2) continue;
    }
    const keys = byMember.get(parts[parts.length - 1]!) ?? [];
    if (keys.length <= MAX_OWNERS) for (const k of keys) refs.add(k);
  }
  return [...refs];
}

export interface EntryLink {
  /** The declaration, as Owner.member. */
  key: string;
  /** The types the entry is about, when the list didn't name this declaration on its own type. */
  on: string[];
}

/** A node type: an interface with BaseNodeMixin's members. Sublayers such as TableCellNode, and BuzzAPI, aren't. */
function isNodeType(index: ApiIndex, name: string): boolean {
  const type = own(index.types, name);
  return type?.kind === "interface" && own(type.members, "removed") === "BaseNodeMixin";
}

/** The type a listed name reaches its last member on: `ComponentNode.remove` → ComponentNode, `figma.currentPage.x` → PageNode. */
function reachedOn(index: ApiIndex, parts: string[]): string | undefined {
  if (parts.length === 2) return own<string>(index.globals, parts[0]!) ?? parts[0];
  const prefix = resolveChain(index, parts.slice(0, -1));
  return prefix && "key" in prefix ? index.decls[prefix.key]?.typeRef : undefined;
}

/**
 * What an entry links to. With an APIs line, its names: a member through `resolveChain`, a type by its exact name; a
 * name the typings don't have throws NoteFormatError. Nothing is hidden from a node type that shares the member:
 * - an inherited member links its declaring type, labelled with the type the list named (`ComponentNode.remove` →
 *   BaseNodeMixin.remove, on ComponentNode);
 * - a member a node type declares itself also links the other node types that declare it, labelled with that type
 *   (`TextNode.textStyleId` → TextPathNode.textStyleId, on TextNode).
 * A declaration the list names on its own declaring type is unlabelled. With `none`, nothing. Without the line, the
 * members its code spans name.
 */
export function entryLinks(entry: NoteEntry, index: ApiIndex): { decls: EntryLink[]; types: string[] } {
  if (entry.apis === undefined) {
    return { decls: apiRefsInEntry(`${entry.title}\n${entry.body}`, index).map((key) => ({ key, on: [] })), types: [] };
  }
  const decls = new Map<string, string[]>();
  const direct = new Set<string>();
  const label = (key: string, type: string) => {
    const on = decls.get(key) ?? [];
    if (!on.includes(type)) on.push(type);
    decls.set(key, on);
  };
  const types: string[] = [];
  for (const name of entry.apis === "none" ? [] : entry.apis) {
    const unknown = () => new NoteFormatError(`${entry.note}#${entry.entry}: "${name}" isn't in the typings`);
    const parts = name.split(".");
    if (parts.length === 1) {
      if (!Object.hasOwn(index.types, name)) throw unknown();
      if (!types.includes(name)) types.push(name);
      continue;
    }
    const hit = resolveChain(index, parts);
    if (!hit || !("key" in hit)) throw unknown();
    const via = reachedOn(index, parts);
    if (via !== undefined && via !== hit.owner) {
      label(hit.key, via);
      continue;
    }
    direct.add(hit.key);
    if (!decls.has(hit.key)) decls.set(hit.key, []);
    if (via === undefined || !isNodeType(index, hit.owner)) continue;
    for (const key of declsByMember(index).get(hit.member) ?? []) {
      if (key !== hit.key && isNodeType(index, key.slice(0, key.indexOf(".")))) label(key, hit.owner);
    }
  }
  return { decls: [...decls].map(([key, on]) => ({ key, on: direct.has(key) ? [] : on })), types };
}

/** A linked entry, with the types its APIs line named the member on when that differs from the declaring type. */
export type LinkedNote = NoteEntry & { on?: string[] };

/** The field-notes entries a declaration or type links to. */
export function notesFor(index: ApiIndex, holder: { notes?: NoteRef[] }): LinkedNote[] {
  return (holder.notes ?? []).flatMap((ref) =>
    index.notes.filter((n) => n.note === ref.note && n.entry === ref.entry).map((n) => (ref.on ? { ...n, on: ref.on } : n)),
  );
}

/** "(about ComponentNode, ComponentSetNode)" for a labelled entry, "" otherwise. */
export function noteLabel(note: { on?: string[] }): string {
  return note.on?.length ? `(about ${note.on.join(", ")})` : "";
}

/** An entry's key as a search result and in the usage log: note#entry, the end of its link. */
export function entryKey(ref: { note: string; entry: string }): string {
  return `${ref.note}#${ref.entry}`;
}

/** An entry's link, at the pinned field-notes release. */
export function noteUrl(note: string, entry: string): string {
  const { repo, tag } = readConfig().fieldNotes;
  return `${repo}/blob/${tag}/${note}#${entry}`;
}
