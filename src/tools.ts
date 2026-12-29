// The MCP server's three tools as plain functions: input in, text out. They don't use the SDK, so tests call them
// directly, and the server (src/mcp.ts) only registers them.
import { existsSync } from "node:fs";
import { check } from "./check.ts";
import { formatFinding, formatLookup, formatSearch, formatSkipped } from "./format.ts";
import { loadIndex } from "./index/load.ts";
import { lookup } from "./lookup.ts";
import { describeHits, search } from "./search.ts";
import type { CheckInput } from "./types.ts";
import { checkLogEntry, logUsage, lookupLogEntries, searchLogEntry, type Client } from "./usage-log.ts";

/** A tool's answer. isError is for input the tool can't use, never for findings. */
export interface ToolText {
  text: string;
  isError?: true;
}

const inputError = (text: string): ToolText => ({ text, isError: true });
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function lookupTool(input: { names: string[] }, env: NodeJS.ProcessEnv = process.env, client?: Client): ToolText {
  const index = loadIndex();
  const results = input.names.map((name) => lookup(index, name));
  logUsage("mcp", lookupLogEntries(results, index.meta.typings), env, client);
  return { text: results.map((r) => formatLookup(r, index)).join("\n\n") };
}

export function searchTool(input: { question: string }, env: NodeJS.ProcessEnv = process.env, client?: Client): ToolText {
  const question = input.question.trim();
  if (!question) return inputError("Pass a question in plain words, such as: bind a variable to a fill color.");
  const index = loadIndex();
  const hits = search(question);
  logUsage("mcp", [searchLogEntry(question, hits, index.meta.typings)], env, client);
  return { text: formatSearch(question, describeHits(index, hits)) };
}

/**
 * Findings, then skipped files, then a closing line that says how the check went: a tool result has no exit code,
 * so an incomplete check has to say so in its text.
 */
export function checkTool(
  input: { code?: string; path?: string | string[]; manifest?: string },
  env: NodeJS.ProcessEnv = process.env,
  client?: Client,
): ToolText {
  const { code, manifest } = input;
  const paths = input.path === undefined ? undefined : [input.path].flat();
  if (code === undefined && paths === undefined) return inputError("Pass `code` (a script) or `path` (a plugin folder or files).");
  if (code !== undefined && paths !== undefined) return inputError("Pass `code` or `path`, not both.");
  if (code !== undefined && manifest !== undefined) return inputError("`manifest` applies to `path`, not to `code`.");
  // An empty script would come back as "No findings": a clean result for a check of nothing.
  if (code !== undefined && !code.trim()) return inputError("`code` is empty: pass the script to check.");
  if (paths?.length === 0) return inputError("`path` needs at least one plugin folder or file.");
  const missing = [...(paths ?? []), ...(manifest !== undefined ? [manifest] : [])].filter((p) => !existsSync(p));
  if (missing.length) {
    return inputError(
      `No such file or directory: ${missing.join(", ")}. Relative paths start from the server's working directory ` +
        `(${process.cwd()}), so pass absolute paths.`,
    );
  }

  const checkInput: CheckInput = code !== undefined ? { kind: "code", code } : { kind: "paths", paths: paths!, manifest };
  const result = check(checkInput);
  logUsage("mcp", [checkLogEntry(checkInput.kind, result, loadIndex().meta.typings)], env, client);

  const lines = [...result.findings.map(formatFinding), ...result.skipped.map(formatSkipped)];
  if (result.skipped.length) {
    lines.push(`The check is incomplete: ${count(result.skipped.length, "file")} couldn't be checked (listed above).`);
  } else if (result.checked === 0) {
    lines.push(`The check is incomplete: no JS/TS or HTML files to check in ${paths!.join(", ")}.`);
  } else if (!result.findings.length) {
    lines.push(code !== undefined ? "No findings in the script." : `No findings in ${count(result.checked, "file")}.`);
  }
  return { text: lines.join("\n") };
}
