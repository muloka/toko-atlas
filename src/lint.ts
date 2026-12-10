// field-notes' rules over collected files: lint_paths in field-notes v5.13.1 scripts/lint_plugin.py.
import { collect, type Collected } from "./files.ts";
import { runRules } from "./rules/run.ts";
import type { CompiledRule } from "./rules/types.ts";
import type { CheckInput, Finding, Skipped } from "./types.ts";

export interface LintOptions {
  /** Overrides the manifest's documentAccess. */
  dynamicPage?: boolean;
}

/** Sorts by path, then line, then rule, keeping earlier order for ties. */
export function sortFindings(findings: Finding[]): Finding[] {
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...findings].sort((a, b) => cmp(a.path, b.path) || a.line - b.line || cmp(a.rule, b.rule));
}

/** Runs the rules on what collect() found. A code string skips the import scanner: it's evaluated, never loaded. */
export function lintCollected(input: CheckInput, collected: Collected, rules: CompiledRule[], opts: LintOptions = {}): Finding[] {
  const active = input.kind === "code" ? rules.filter((r) => r.rule !== "import-loader-regex") : rules;
  const ctx = { dynamicPage: opts.dynamicPage ?? collected.dynamicPage, projectFiles: collected.projectFiles };
  return sortFindings(collected.chunks.flatMap((chunk) => runRules(chunk, active, ctx)));
}

export function lint(input: CheckInput, rules: CompiledRule[], opts: LintOptions = {}): { findings: Finding[]; skipped: Skipped[] } {
  const collected = collect(input);
  return { findings: lintCollected(input, collected, rules, opts), skipped: collected.skipped };
}
