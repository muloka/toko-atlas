// Runs field-notes rules on one chunk, as rules/README.md "Matching" and "Guard kinds" specify,
// following _lint_code_chunk and _guard_skips in field-notes v5.1.1 scripts/lint_plugin.py.
import { scanText } from "../lexer.ts";
import type { Chunk, Finding, Role, Scan } from "../types.ts";
import type { CompiledRule, RuleRole, RunContext } from "./types.ts";

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9]*)\}/g;
const UNCLOSED_LITERAL_CHARS = 240;

export function roleApplies(ruleRole: RuleRole, chunkRole: Role): boolean {
  return ruleRole === "any" || chunkRole === ruleRole || chunkRole === "both";
}

export function formatMessage(rule: CompiledRule, match: RegExpExecArray): string {
  return rule.message.replace(PLACEHOLDER, (whole, name: string) =>
    Object.hasOwn(rule.captures, name) ? (match[rule.captures[name]!] ?? "") : whole,
  );
}

/** Offsets where each line starts, so a match's line is a binary search. */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

/** The number of "\n" before `offset`. */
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

/** The balanced {...} starting at `open`, counting braces only, or the next 240 characters if it never closes. */
function braceObject(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return text.slice(open, i + 1);
    }
  }
  // Characters as Python counts them: code points.
  return Array.from(text.slice(open, open + 2 * UNCLOSED_LITERAL_CHARS)).slice(0, UNCLOSED_LITERAL_CHARS).join("");
}

// skipIfProjectMatches results, per context and rule, so a project is scanned once per rule.
const projectMatchCache = new WeakMap<RunContext, Map<string, boolean>>();

function projectMatches(rule: CompiledRule, ctx: RunContext): boolean {
  if (rule.guard?.kind !== "skipIfProjectMatches") return false;
  let cache = projectMatchCache.get(ctx);
  if (!cache) projectMatchCache.set(ctx, (cache = new Map()));
  let hit = cache.get(rule.id);
  if (hit === undefined) {
    const { scan, role } = rule.guard.params;
    hit = ctx.projectFiles.some((f) => roleApplies(role, f.role) && rule.guardRegex!.test(scanText(f.text, scan)));
    cache.set(rule.id, hit);
  }
  return hit;
}

export function runRules(chunk: Chunk, rules: CompiledRule[], ctx: RunContext): Finding[] {
  const texts = new Map<Scan, { text: string; starts: number[]; lines: string[] }>();
  const scanned = (scan: Scan) => {
    let t = texts.get(scan);
    if (!t) {
      const text = scanText(chunk.text, scan);
      t = { text, starts: lineStarts(text), lines: text.split("\n") };
      texts.set(scan, t);
    }
    return t;
  };

  const findings: Finding[] = [];
  for (const rule of rules) {
    if (!roleApplies(rule.role, chunk.role)) continue;
    if (rule.dynamicPageOnly && !ctx.dynamicPage) continue;
    const { text, starts, lines } = scanned(rule.scan);
    let assigned: Map<string, number[]> | undefined;

    const skips = (m: RegExpExecArray, relLine: number): boolean => {
      const guard = rule.guard;
      if (guard === null) return false;
      switch (guard.kind) {
        case "skipIfReceiverAssignedAbove": {
          const recv = m[guard.params.receiverGroup];
          if (!recv) return false;
          if (!assigned) {
            assigned = new Map();
            for (const am of text.matchAll(rule.guardRegex!)) {
              const name = am[guard.params.assignReceiverGroup];
              if (name === undefined) continue;
              const list = assigned.get(name) ?? [];
              list.push(lineIndex(starts, am.index));
              assigned.set(name, list);
            }
          }
          return (assigned.get(recv) ?? []).some((a) => relLine - a >= 0 && relLine - a <= guard.params.linesAbove);
        }
        case "skipIfTextWithinLinesAbove": {
          const window = lines.slice(Math.max(0, relLine - guard.params.linesAbove), relLine + 1);
          return window.join("\n").includes(guard.params.text);
        }
        case "skipIfCaptureMatches":
          return rule.guardRegex!.test(m[guard.params.group] ?? "");
        case "skipIfProjectMatches":
          return projectMatches(rule, ctx);
        case "skipIfObjectLiteralContains":
          return braceObject(text, m.index + m[0].length - 1).includes(guard.params.text);
      }
    };

    for (const m of text.matchAll(rule.regex)) {
      const relLine = lineIndex(starts, m.index);
      if (skips(m, relLine)) continue;
      findings.push({
        id: rule.id,
        rule: rule.rule,
        path: chunk.path,
        line: chunk.firstLine + relLine,
        message: formatMessage(rule, m),
        source: "field-notes",
        note: rule.note,
        entry: rule.entry,
      });
    }
  }
  return findings;
}
