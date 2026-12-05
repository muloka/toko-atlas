import { own, type ApiIndex, type TypeInfo } from "./types.ts";

export type ChainResult = { key: string; owner: string; member: string } | { missingOn: string; member: string } | null;

/**
 * Resolves a member chain such as ["figma", "variables", "getLocalVariablesAsync"] or ["RectangleNode", "fills"].
 * parts[0] is a global or a type name. The walk goes through each member's typeRef. Returns `missingOn` when a type
 * lacks the next member, and null when the walk can't continue: an unknown start, or a member without a plain typeRef
 * before the last part.
 */
export function resolveChain(index: ApiIndex, parts: string[]): ChainResult {
  const [first, ...rest] = parts;
  if (first === undefined || rest.length === 0) return null;
  const start: string | undefined = own<string>(index.globals, first) ?? (own(index.types, first) ? first : undefined);
  if (start === undefined) return null;
  let cur: string = start;
  for (let i = 0; i < rest.length; i++) {
    const member = rest[i]!;
    const type: TypeInfo | undefined = own(index.types, cur);
    if (!type || type.kind !== "interface") return null;
    const owner: string | undefined = own(type.members, member);
    if (owner === undefined) return { missingOn: cur, member };
    const key: string = `${owner}.${member}`;
    if (i === rest.length - 1) return { key, owner, member };
    const next: string | undefined = own(index.decls, key)?.typeRef;
    if (next === undefined) return null;
    cur = next;
  }
  return null;
}
