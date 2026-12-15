// Lookup first: a code name in a search question that lookup resolves to one member or type comes first among the
// API results. See docs/2026-12-14-lookup-first-design.md; its numbers were measured with exactly these rules.
import type { ApiIndex } from "./index/types.ts";
import { lookup } from "./lookup.ts";
import type { SearchHit } from "./search.ts";

/** A member or type a question names. */
export interface NamedHit {
  key: string;
  kind: "member" | "type";
}

/** A name, or a dotted chain of names with `?.` and `[…]`. */
const CHAIN = /[A-Za-z_$][\w$]*(?:(?:\?\.|\.)[A-Za-z_$][\w$]*|\[[^\]]*\])*/g;
const hasCaseChange = (name: string) => /[a-z0-9][A-Z]/.test(name);

/**
 * The code names in a question, as written, in question order. Inside backticks every name counts. Outside them, a
 * name counts when it's dotted, has a case change inside it, is followed by `(`, or is an all-capitals type name; and
 * a one-word question counts whole. A plain word never counts, even capitalised.
 */
export function codeNames(index: ApiIndex, question: string): string[] {
  const names: string[] = [];
  for (const quoted of question.matchAll(/`([^`]+)`/g)) for (const c of quoted[1]!.matchAll(CHAIN)) names.push(c[0]);
  const outside = question.replace(/`[^`]+`/g, " ");
  const whole = outside.trim().replace(/[?.!,:;]+$/, "");
  if (!names.length && /^[A-Za-z_$][\w$]*$/.test(whole)) return [whole];
  for (const c of outside.matchAll(CHAIN)) {
    const name = c[0];
    const dotted = /[.[]/.test(name);
    const call = /^\s*\(/.test(outside.slice(c.index + name.length));
    const capsType = /^[A-Z][A-Z0-9]+$/.test(name) && Object.hasOwn(index.types, name);
    if (dotted || hasCaseChange(name) || call || capsType) names.push(name);
  }
  return names;
}

/**
 * What a code name names, by lookup: one live member (a deprecated one's replacement) or one type, else null. Two
 * guards keep out lookup's fallbacks: a dotted name whose root isn't a global or a type counts only when its last part
 * has a case change (so `console.error` isn't `NotificationOptions.error`), and a type counts only in its exact case.
 */
export function resolveName(index: ApiIndex, name: string): NamedHit | null {
  const parts = name.replace(/\?\./g, ".").replace(/\[[^\]]*\]/g, "").split(".");
  const root = parts[0]!;
  const last = parts.at(-1)!;
  const knownRoot = Object.hasOwn(index.globals, root) || Object.hasOwn(index.types, root);
  if (parts.length > 1 && !knownRoot && !hasCaseChange(last)) return null;
  const r = lookup(index, name);
  if (r.kind === "member") {
    const key = r.decl.deprecated ? r.decl.replacement : r.key;
    return key && index.decls[key] && !index.decls[key].deprecated ? { key, kind: "member" } : null;
  }
  if (r.kind === "type" && parts.length === 1 && root === r.name) return { key: r.name, kind: "type" };
  return null;
}

/**
 * Puts what the question names first among the API results, in question order, at most `apiLimit` of them. They take
 * the API places from the first onward, the ranked API results move down and any past the limit drop off; entries keep
 * their places, and named results with no place left go at the end. A named result keeps the ranking's score for its
 * key, or 0 if the ranking didn't find it, and has `named: true`. Returns `hits` itself when nothing is named.
 */
export function namedFirst(index: ApiIndex, question: string, hits: SearchHit[], apiLimit = 5): SearchHit[] {
  const found: NamedHit[] = [];
  for (const name of codeNames(index, question)) {
    const n = resolveName(index, name);
    if (n && !found.some((f) => f.key === n.key)) found.push(n);
  }
  const promoted = found.slice(0, apiLimit);
  if (!promoted.length) return hits;
  const score = new Map(hits.map((h) => [h.key, h.score]));
  const keys = new Set(promoted.map((p) => p.key));
  const api: SearchHit[] = [
    ...promoted.map((p): SearchHit => ({ ...p, score: score.get(p.key) ?? 0, named: true })),
    ...hits.filter((h) => h.kind !== "entry" && !keys.has(h.key)),
  ].slice(0, apiLimit);
  let a = 0;
  const placed = hits.flatMap((h) => (h.kind === "entry" ? [h] : a < api.length ? [api[a++]!] : []));
  return [...placed, ...api.slice(a)];
}
