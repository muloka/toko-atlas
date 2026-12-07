// The text the command line prints and the MCP tools return: one format for both.
import type { ApiIndex } from "./index/types.ts";
import type { LookupResult } from "./lookup.ts";
import { noteLabel, noteUrl, type LinkedNote } from "./notes.ts";
import type { SearchResult } from "./search.ts";
import type { Finding, Skipped } from "./types.ts";

const indent = (text: string, by = "  ") => text.replace(/^/gm, by);

export function formatFinding(f: Finding): string {
  const see = f.note && f.entry ? ` (see ${noteUrl(f.note, f.entry)})` : "";
  return `${f.path}:${f.line}: [${f.rule}] ${f.message}${see}`;
}

export function formatSkipped(s: Skipped): string {
  return `skipped: ${s.path} (${s.reason})`;
}

function formatNotes(notes: LinkedNote[]): string[] {
  if (!notes.length) return [];
  const line = (n: LinkedNote) => `  - ${noteLabel(n) ? `${noteLabel(n)} ` : ""}${n.title.replaceAll("`", "")}: ${noteUrl(n.note, n.entry)}`;
  return ["  Field notes:", ...notes.map(line)];
}

export function formatLookup(r: LookupResult, index: ApiIndex): string {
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
      const guides = r.guides.length ? ["  Guides:", ...r.guides.map((u) => `  - ${u}`)] : [];
      return [...lines, ...guides, ...formatNotes(r.notes)].join("\n");
    }
    case "type": {
      const info = r.info;
      if (info.kind === "type") {
        return [`${r.name} = ${info.definition ?? "?"}`, indent(info.doc || "(no doc)"), ...formatNotes(r.notes)].join("\n");
      }
      const own = Object.values(info.members).filter((o) => o === r.name).length;
      const ext = info.extends.length ? `, extends ${info.extends.join(", ")}` : "";
      const head = `${r.name}  [interface, ${Object.keys(info.members).length} members, ${own} own${ext}]`;
      return [head, indent(info.doc || "(no doc)"), ...formatNotes(r.notes)].join("\n");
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

export function formatSearch(question: string, results: SearchResult[]): string {
  if (!results.length) return `No API members match "${question}".`;
  // An entry or guide linked from several results prints once, under the first: every line costs the agent context.
  const shown = new Set<string>();
  return results
    .map((r) => {
      const notes = r.notes.filter((n) => !shown.has(n.url));
      for (const n of notes) shown.add(n.url);
      const guides = r.guides.filter((u) => !shown.has(u));
      for (const u of guides) shown.add(u);
      return [
        r.summary ? `${r.key}  ${r.summary}` : r.key,
        ...r.warnings.map((w) => `  ! ${w}`),
        ...notes.map((n) => `  - field notes${noteLabel(n) ? ` ${noteLabel(n)}` : ""}: ${n.title}: ${n.url}`),
        ...guides.map((u) => `  - guide: ${u}`),
      ].join("\n");
    })
    .join("\n");
}
