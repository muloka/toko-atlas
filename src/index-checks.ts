// Typings checks: calls the typings don't have, or mark deprecated on every overload. Only Atlas makes these;
// field-notes' linter can't see them (docs/2026-12-05-vision.md, question 4).
import { scanText } from "./lexer.ts";
import { resolveChain } from "./index/resolve.ts";
import { own, type ApiIndex, type Decl } from "./index/types.ts";
import type { Chunk, Finding } from "./types.ts";

// A chain from the figma global. `?.` resolves like `.`, and a chain may span lines.
const FIGMA_CHAIN = /(?<![A-Za-z0-9_$.])figma(?:\s*\??\.\s*[A-Za-z_$][A-Za-z0-9_$]*)+/g;
const CHAIN_LINK = /\s*\??\.\s*([A-Za-z_$][A-Za-z0-9_$]*)/dg;
// A method call through any receiver.
const CALL = /\.\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/dg;

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}
function lineIndex(starts: number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid]! <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// Methods whose every declaration is deprecated on every overload, by member name.
const deprecatedCache = new WeakMap<ApiIndex, Map<string, string[]>>();
function fullyDeprecatedMethods(index: ApiIndex): Map<string, string[]> {
  let map = deprecatedCache.get(index);
  if (!map) {
    const byMember = new Map<string, string[]>();
    for (const key of Object.keys(index.decls)) {
      const member = key.slice(key.indexOf(".") + 1);
      byMember.set(member, [...(byMember.get(member) ?? []), key]);
    }
    map = new Map();
    for (const [member, keys] of byMember) {
      const decls = keys.map((k) => index.decls[k]!);
      if (decls.every((d) => d.deprecated && d.kind === "method")) map.set(member, keys);
    }
    deprecatedCache.set(index, map);
  }
  return map;
}

function deprecatedMessage(shown: string, decl: Decl, typings: string): string {
  const use = decl.replacement ? `; use \`${decl.replacement}\` instead` : "";
  return `\`${shown}\` is deprecated in @figma/plugin-typings ${typings}${use}.`;
}

/** Typings findings for one chunk: worker and both chunks only, over its codeOnly text. Each API once per line. */
export function indexFindings(chunk: Chunk, index: ApiIndex): Finding[] {
  if (chunk.role === "ui") return [];
  const text = scanText(chunk.text, "codeOnly");
  const starts = lineStarts(text);
  const lineAt = (offset: number) => chunk.firstLine + lineIndex(starts, offset);
  const typings = index.meta.typings;
  const findings: Finding[] = [];
  const base = { path: chunk.path, source: "typings" as const };

  for (const m of text.matchAll(FIGMA_CHAIN)) {
    const parts = ["figma"];
    for (const link of m[0].slice("figma".length).matchAll(CHAIN_LINK)) {
      const member = link[1]!;
      const offset = m.index + "figma".length + link.indices![1]![0];
      parts.push(member);
      const hit = resolveChain(index, parts);
      if (hit === null) break;
      if ("missingOn" in hit) {
        findings.push({
          ...base,
          id: "index-unknown-member",
          rule: "unknown-api",
          line: lineAt(offset),
          message: `\`${parts.join(".")}\` isn't in @figma/plugin-typings ${typings}: ${hit.missingOn} has no member \`${member}\`.`,
          api: `${hit.missingOn}.${member}`,
        });
        break;
      }
      const decl = own(index.decls, hit.key)!;
      if (decl.deprecated) {
        findings.push({
          ...base,
          id: "index-deprecated-member",
          rule: "deprecated-api",
          line: lineAt(offset),
          message: deprecatedMessage(parts.join("."), decl, typings),
          api: hit.key,
        });
      }
    }
  }

  const deprecated = fullyDeprecatedMethods(index);
  for (const m of text.matchAll(CALL)) {
    const keys = deprecated.get(m[1]!);
    if (!keys) continue;
    const decl = index.decls[keys[0]!]!;
    findings.push({
      ...base,
      id: "index-deprecated-member",
      rule: "deprecated-api",
      line: lineAt(m.indices![1]![0]),
      message: deprecatedMessage(keys.length === 1 ? keys[0]! : `.${m[1]}()`, decl, typings),
      api: keys[0]!,
    });
  }

  // Each API at most once per line: a call matched as a chain and as .name( is one finding.
  const seen = new Set<string>();
  return findings
    .sort((a, b) => a.line - b.line)
    .filter((f) => {
      const key = `${f.line}\0${f.api}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
