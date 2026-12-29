// An opt-in log of what was asked, for building search tests from real agent questions (stage 2).
// Set TOKO_ATLAS_LOG to a file path; each command or tool call appends one JSON line per entry. Off by default.
// It never records a checked script's code or file paths, only finding ids and lines.
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { CheckResult } from "./check.ts";
import type { LookupResult } from "./lookup.ts";
import type { SearchHit } from "./search.ts";
import type { CheckInput } from "./types.ts";

/** Whether the call came from the command line or the MCP server. */
export type Via = "cli" | "mcp";

/** The MCP client that made a call, as it names itself. */
export interface Client {
  name: string;
  version: string;
}

/** `client` is for MCP calls. A line has no `client` when the call didn't say who made it. */
export function logUsage(
  via: Via,
  entries: Record<string, unknown>[],
  env: NodeJS.ProcessEnv = process.env,
  client?: Client,
): void {
  const file = env.TOKO_ATLAS_LOG;
  if (!file || !entries.length) return;
  const time = new Date().toISOString();
  try {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, entries.map((e) => JSON.stringify({ time, via, client, ...e }) + "\n").join(""));
  } catch {
    // A log that can't be written never changes a command's result.
  }
}

/** One entry per name looked up, with what it found. */
export function lookupLogEntries(results: LookupResult[], typings: string): Record<string, unknown>[] {
  return results.map((r) => ({
    command: "lookup",
    typings,
    query: r.query,
    result: r.kind,
    ...(r.kind === "member" ? { key: r.key } : {}),
    ...(r.kind === "candidates" ? { keys: r.keys.slice(0, 10), count: r.keys.length } : {}),
    ...(r.kind === "missing" && r.missingOn ? { missingOn: r.missingOn, member: r.member } : {}),
  }));
}

export function searchLogEntry(question: string, hits: SearchHit[], typings: string): Record<string, unknown> {
  return { command: "search", typings, question, results: hits.map((h) => h.key) };
}

export function checkLogEntry(input: CheckInput["kind"], result: CheckResult, typings: string): Record<string, unknown> {
  return {
    command: "check",
    typings,
    input,
    checked: result.checked,
    skipped: result.skipped.length,
    findings: result.findings.map((f) => ({ id: f.id, line: f.line })),
  };
}
