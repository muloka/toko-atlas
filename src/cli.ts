#!/usr/bin/env node
// toko-atlas lookup | search | check
import { existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { check } from "./check.ts";
import { formatFinding, formatLookup, formatSkipped } from "./format.ts";
import { loadIndex } from "./index/load.ts";
import { lookup } from "./lookup.ts";
import { search } from "./search.ts";
import { checkLogEntry, logUsage, lookupLogEntries, searchLogEntry } from "./usage-log.ts";

const USAGE = `Usage:
  toko-atlas lookup <name>...       What the typings say about figma.a.b, Type.member, Type or a member name
  toko-atlas search <question...>   API members for a plain-language question
  toko-atlas check [path...]        Check a plugin folder or files; with no path or "-", a script on stdin

Options:
  --json              Print the results as JSON
  --manifest <file>   check: the manifest.json to use
  -h, --help          Show this help

Exit codes: 0 ok; 1 check found something, or lookup found nothing; 2 usage error, a path that doesn't exist,
or check couldn't check a file (it says which on stderr) or found no JS/TS or HTML files.`;

class UsageError extends Error {}

const out = (text: string) => process.stdout.write(text + "\n");

function readStdin(): string {
  return readFileSync(0, "utf8");
}

function main(argv: string[]): number {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: { json: { type: "boolean" }, manifest: { type: "string" }, help: { type: "boolean", short: "h" } },
    });
  } catch (err) {
    throw new UsageError((err as Error).message);
  }
  const { values, positionals } = parsed;
  if (values.help) {
    out(USAGE);
    return 0;
  }
  const [command, ...args] = positionals;
  if (values.manifest !== undefined && command !== "check") throw new UsageError("--manifest applies to check only");

  switch (command) {
    case "lookup": {
      if (!args.length) throw new UsageError("lookup needs a name, such as figma.variables.getLocalVariablesAsync");
      const index = loadIndex();
      const results = args.map((q) => lookup(index, q));
      logUsage("cli", lookupLogEntries(results, index.meta.typings));
      out(values.json ? JSON.stringify(results, null, 2) : results.map((r) => formatLookup(r, index)).join("\n\n"));
      return results.some((r) => r.kind === "missing") ? 1 : 0;
    }
    case "search": {
      const question = args.join(" ").trim();
      if (!question) throw new UsageError("search needs a question, such as: search bind a variable to a fill");
      const hits = search(question);
      logUsage("cli", [searchLogEntry(question, hits, loadIndex().meta.typings)]);
      if (values.json) out(JSON.stringify(hits, null, 2));
      else {
        const index = loadIndex();
        for (const h of hits) {
          const doc = index.decls[h.key]!.doc.split("\n")[0]!;
          out(doc ? `${h.key}  ${doc.length > 100 ? doc.slice(0, 99) + "…" : doc}` : h.key);
        }
      }
      return 0;
    }
    case "check": {
      const fromStdin = args.length === 0 || (args.length === 1 && args[0] === "-");
      if (!fromStdin && args.includes("-")) throw new UsageError('"-" (stdin) can\'t be combined with paths');
      if (fromStdin && values.manifest !== undefined) throw new UsageError("--manifest applies to paths, not to a script on stdin");
      if (fromStdin && process.stdin.isTTY) throw new UsageError("check needs a path, or a script on stdin");
      for (const p of [...(fromStdin ? [] : args), ...(values.manifest !== undefined ? [values.manifest] : [])]) {
        if (!existsSync(p)) throw new UsageError(`no such file or directory: ${p}`);
      }
      const result = check(
        fromStdin ? { kind: "code", code: readStdin() } : { kind: "paths", paths: args, manifest: values.manifest },
      );
      logUsage("cli", [checkLogEntry(fromStdin ? "code" : "paths", result, loadIndex().meta.typings)]);
      if (values.json) out(JSON.stringify(result, null, 2));
      else for (const f of result.findings) out(formatFinding(f));
      for (const s of result.skipped) process.stderr.write(formatSkipped(s) + "\n");
      // An incomplete check isn't a clean one.
      if (result.skipped.length) return 2;
      if (result.checked === 0) {
        process.stderr.write(`toko-atlas: no JS/TS or HTML files to check in ${args.join(", ")}\n`);
        return 2;
      }
      return result.findings.length ? 1 : 0;
    }
    case undefined:
      throw new UsageError("no command given");
    default:
      throw new UsageError(`unknown command: ${command}`);
  }
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  if (!(err instanceof UsageError)) throw err;
  process.stderr.write(`toko-atlas: ${err.message}\n\n${USAGE}\n`);
  process.exitCode = 2;
}
