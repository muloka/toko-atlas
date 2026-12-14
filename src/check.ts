// atlas_check: field-notes' rules plus the typings checks, deduplicated, and a syntax check for a script on stdin.
import { readFileSync } from "node:fs";
import { API_MAP } from "./api-map.ts";
import { collect } from "./files.ts";
import { indexFindings } from "./index-checks.ts";
import { loadIndex } from "./index/load.ts";
import { scanText } from "./lexer.ts";
import { lintCollected, sortFindings, type LintOptions } from "./lint.ts";
import { dataPath } from "./paths.ts";
import { loadRules } from "./rules/load.ts";
import { roleApplies } from "./rules/run.ts";
import type { CompiledRule } from "./rules/types.ts";
import { syntaxFinding } from "./syntax.ts";
import type { CheckInput, Finding, Skipped } from "./types.ts";

let rules: CompiledRule[] | undefined;

// The same test as field-notes' documentchange-without-loadall guard: a call in any worker file, comments ignored.
const LOAD_ALL_PAGES = /\bloadAllPagesAsync\s*\(/;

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
  // A script on stdin counts only its own call, like field-notes' loadAllPagesAsync guards: the host plugin may not
  // load pages, or may not have finished (#9).
  const pagesLoaded = collected.projectFiles.some(
    (f) => roleApplies("worker", f.role) && LOAD_ALL_PAGES.test(scanText(f.text, "noComments")),
  );
  const script = input.kind === "code";
  const typings = collected.chunks
    .flatMap((chunk) => indexFindings(chunk, index, { dynamicPage, pagesLoaded, script }))
    .filter((f) => !covered.has(`${f.path}\0${f.line}\0${f.api}`));

  const syntax = input.kind === "code" ? syntaxFinding(collected.chunks[0]!.text) : null;
  const findings = [...(syntax ? [syntax] : []), ...fieldNotes, ...typings];
  return { findings: sortFindings(findings), skipped: collected.skipped, checked: collected.checked };
}
