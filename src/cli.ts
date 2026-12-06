#!/usr/bin/env node
// toko-atlas lookup | search | check
import { existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { check } from "./check.ts";
import { readConfig } from "./config.ts";
import { loadIndex } from "./index/load.ts";
import type { ApiIndex, NoteEntry } from "./index/types.ts";
import { lookup, type LookupResult } from "./lookup.ts";
import { search } from "./search.ts";
import type { Finding } from "./types.ts";
import { logUsage } from "./usage-log.ts";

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
const indent = (text: string, by = "  ") => text.replace(/^/gm, by);

function noteUrl(note: string, entry: string): string {
  const { repo, tag } = readConfig().fieldNotes;
  return `${repo}/blob/${tag}/${note}#${entry}`;
}

function formatFinding(f: Finding): string {
  const see = f.note && f.entry ? ` (see ${noteUrl(f.note, f.entry)})` : "";
  return `${f.path}:${f.line}: [${f.rule}] ${f.message}${see}`;
}

function formatNotes(notes: NoteEntry[]): string[] {
  if (!notes.length) return [];
  return ["  Field notes:", ...notes.map((n) => `  - ${n.title.replaceAll("`", "")}: ${noteUrl(n.note, n.entry)}`)];
}

function formatLookup(r: LookupResult, index: ApiIndex): string {
  const typings = `@figma/plugin-typings ${index.meta.typings}`;
  switch (r.kind) {
    case "member": {
      const owner = r.key.split(".")[0]!;
      const where = r.via !== owner ? `  (on ${r.via}, declared in ${owner})` : "";
      const throws = "throws under dynamic-page";
      const flags = [r.decl.kind, r.decl.readonly && "readonly", r.decl.deprecated && "deprecated", r.decl.throwsUnderDynamicPage && throws]
        .filter(Boolean)
        .join(", ");
      const lines = [`${r.key}  [${flags}]${where}`];
      for (const s of r.decl.signatures) {
        const note = s.deprecated && !r.decl.deprecated ? `   (deprecated overload${s.throwsUnderDynamicPage ? `; ${throws}` : ""})` : "";
        lines.push(`  ${s.text}${note}`);
      }
      if (r.decl.deprecated) lines.push(r.decl.replacement ? `  Deprecated: use ${r.decl.replacement} instead.` : "  Deprecated.");
      lines.push(r.decl.doc ? indent(r.decl.doc) : "  (no doc)");
      return [...lines, ...formatNotes(r.notes)].join("\n");
    }
    case "type": {
      const info = r.info;
      if (info.kind === "type") return `${r.name} = ${info.definition ?? "?"}\n${indent(info.doc || "(no doc)")}`;
      const own = Object.values(info.members).filter((o) => o === r.name).length;
      const ext = info.extends.length ? `, extends ${info.extends.join(", ")}` : "";
      return `${r.name}  [interface, ${Object.keys(info.members).length} members, ${own} own${ext}]\n${indent(info.doc || "(no doc)")}`;
    }
    case "candidates": {
      const shown = r.keys.slice(0, 20).map((k) => `  ${k}${index.decls[k]!.deprecated ? "  [deprecated]" : ""}`);
      const more = r.keys.length > 20 ? [`  … ${r.keys.length - 20} more`] : [];
      return [`${r.query}: ${r.keys.length} declarations`, ...shown, ...more].join("\n");
    }
    case "missing":
      return r.missingOn
        ? `${r.query}: not in ${typings}: ${r.missingOn} has no member \`${r.member}\`.`
        : `${r.query}: nothing found in ${typings}.`;
  }
}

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
      logUsage(
        results.map((r) => ({
          command: "lookup",
          typings: index.meta.typings,
          query: r.query,
          result: r.kind,
          ...(r.kind === "member" ? { key: r.key } : {}),
          ...(r.kind === "candidates" ? { keys: r.keys.slice(0, 10), count: r.keys.length } : {}),
          ...(r.kind === "missing" && r.missingOn ? { missingOn: r.missingOn, member: r.member } : {}),
        })),
      );
      out(values.json ? JSON.stringify(results, null, 2) : results.map((r) => formatLookup(r, index)).join("\n\n"));
      return results.some((r) => r.kind === "missing") ? 1 : 0;
    }
    case "search": {
      const question = args.join(" ").trim();
      if (!question) throw new UsageError("search needs a question, such as: search bind a variable to a fill");
      const hits = search(question);
      logUsage([{ command: "search", typings: loadIndex().meta.typings, question, results: hits.map((h) => h.key) }]);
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
      logUsage([
        {
          command: "check",
          typings: loadIndex().meta.typings,
          input: fromStdin ? "code" : "paths",
          checked: result.checked,
          skipped: result.skipped.length,
          findings: result.findings.map((f) => ({ id: f.id, line: f.line })),
        },
      ]);
      if (values.json) out(JSON.stringify(result, null, 2));
      else for (const f of result.findings) out(formatFinding(f));
      for (const s of result.skipped) process.stderr.write(`skipped: ${s.path} (${s.reason})\n`);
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
