// atlas_check: field-notes' rules plus the typings checks, deduplicated.
import { readFileSync } from "node:fs";
import { API_MAP } from "./api-map.ts";
import { collect } from "./files.ts";
import { indexFindings } from "./index-checks.ts";
import { loadIndex } from "./index/load.ts";
import { lintCollected, sortFindings, type LintOptions } from "./lint.ts";
import { dataPath } from "./paths.ts";
import { loadRules } from "./rules/load.ts";
import type { CompiledRule } from "./rules/types.ts";
import type { CheckInput, Finding, Skipped } from "./types.ts";

let rules: CompiledRule[] | undefined;

export interface CheckResult {
  findings: Finding[];
  /** Files that couldn't be checked, and why. */
  skipped: Skipped[];
  /** How many files were read (a code string counts as one). */
  checked: number;
}

export function check(input: CheckInput, opts: LintOptions = {}): CheckResult {
  rules ??= loadRules(JSON.parse(readFileSync(dataPath("lint-rules.json"), "utf8")));
  const index = loadIndex();
  const collected = collect(input);
  const fieldNotes = lintCollected(input, collected, rules, opts);

  // A field-notes finding about the same API on the same line says it better, with the live-verified fix.
  const covered = new Set(fieldNotes.flatMap((f) => (API_MAP[f.id] ?? []).map((e) => `${f.path}\0${f.line}\0${e.api}`)));
  const dynamicPage = opts.dynamicPage ?? collected.dynamicPage;
  const typings = collected.chunks
    .flatMap((chunk) => indexFindings(chunk, index, { dynamicPage }))
    .filter((f) => !covered.has(`${f.path}\0${f.line}\0${f.api}`));

  return { findings: sortFindings([...fieldNotes, ...typings]), skipped: collected.skipped, checked: collected.checked };
}
