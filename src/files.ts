// Which code atlas_check checks, and as what: spec/files-and-roles.md.
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { scanText } from "./lexer.ts";
import type { ProjectFile } from "./rules/types.ts";
import type { CheckInput, Chunk, Role, Skipped } from "./types.ts";

const SKIP_DIRS = new Set([".git", "node_modules", ".venv", "venv", "__pycache__", ".next", ".turbo", "dist", "build"]);
const CODE_EXTS = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx"]);
const PAGE_EXTS = new Set([".html", ".htm"]);
const MARKER = /(?<![A-Za-z0-9_$])(figma\.|parent\.postMessage|document\.|window\.)/g;

export interface Collected {
  chunks: Chunk[];
  projectFiles: ProjectFile[];
  dynamicPage: boolean;
  skipped: Skipped[];
  /** How many files were read (a code string counts as one). */
  checked: number;
}

/** A file's role from its codeOnly text, by whole-word markers. */
export function detectRole(codeOnly: string): Role {
  let figma = false;
  let dom = false;
  for (const m of codeOnly.matchAll(MARKER)) {
    if (m[1] === "figma.") figma = true;
    else dom = true;
    if (figma && dom) break;
  }
  if (figma && !dom) return "worker";
  if (dom && !figma) return "ui";
  return "both";
}

// The next HTML comment, or <script>/<style> start tag. Attribute values may be quoted and contain ">".
const HTML_NEXT = /<!--|<(script|style)(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const ATTR_NAME = /([^\s"'>/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;

function countNewlines(text: string, end: number): number {
  let n = 0;
  for (let i = text.indexOf("\n"); i !== -1 && i < end; i = text.indexOf("\n", i + 1)) n++;
  return n;
}

/**
 * The inline <script>s of a page (no src attribute, any type), each with the line where its opening tag ends.
 * Like Python's HTMLParser, it skips HTML comments, and treats <script> and <style> contents as raw text.
 */
export function extractScripts(html: string): { firstLine: number; text: string }[] {
  const scripts: { firstLine: number; text: string }[] = [];
  const next = new RegExp(HTML_NEXT.source, "gi");
  let pos = 0;
  while (pos < html.length) {
    next.lastIndex = pos;
    const m = next.exec(html);
    if (!m) break;
    if (m[1] === undefined) {
      const end = html.indexOf("-->", m.index + 4);
      pos = end === -1 ? html.length : end + 3;
      continue;
    }
    const tag = m[1].toLowerCase();
    const start = m.index + m[0].length;
    const close = new RegExp(`</${tag}`, "gi");
    close.lastIndex = start;
    const c = close.exec(html);
    const end = c ? c.index : html.length;
    const hasSrc = Array.from((m[2] ?? "").matchAll(ATTR_NAME), (a) => a[1]!.toLowerCase()).includes("src");
    if (tag === "script" && !hasSrc) {
      scripts.push({ firstLine: 1 + countNewlines(html, start), text: html.slice(start, end) });
    }
    pos = c ? end + c[0].length : html.length;
  }
  return scripts;
}

/** Python reads files with universal newlines: \r\n and \r become \n. */
function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

const decoder = new TextDecoder("utf-8", { fatal: false });

function errorReason(err: unknown): string {
  const e = err as NodeJS.ErrnoException;
  return (e.message ?? String(err)).replace(/, \w+ '.*'$/s, "");
}

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}
function exists(p: string): boolean {
  try {
    statSync(p);
    return true;
  } catch {
    return false;
  }
}
function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function readManifest(file: string): Record<string, unknown> {
  try {
    const json: unknown = JSON.parse(readFileSync(file, "utf8"));
    return typeof json === "object" && json !== null && !Array.isArray(json) ? (json as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** A manifest entry's real path, when it names an existing file. */
function manifestFile(dir: string, entry: unknown): string | null {
  if (typeof entry !== "string" || !entry.trim()) return null;
  try {
    const real = realpathSync(resolve(dir, entry));
    return isFile(real) ? real : null;
  } catch {
    return null;
  }
}

export function collect(input: CheckInput): Collected {
  if (input.kind === "code") {
    const text = normalizeNewlines(input.code);
    const role = detectRole(scanText(text, "codeOnly"));
    return { chunks: [{ path: "<code>", role, firstLine: 1, text }], projectFiles: [{ role, text }], dynamicPage: true, skipped: [], checked: 1 };
  }

  const cwd = resolve(input.cwd ?? process.cwd());
  const given = input.paths.map((p) => resolve(cwd, p));
  const skipped: Skipped[] = [];

  // The manifest
  let manifestPath = input.manifest !== undefined ? resolve(cwd, input.manifest) : undefined;
  if (manifestPath === undefined && given.length === 1 && isDir(given[0]!) && isFile(join(given[0]!, "manifest.json"))) {
    manifestPath = join(given[0]!, "manifest.json");
  }
  const hasManifest = manifestPath !== undefined && isFile(manifestPath);
  const manifest = hasManifest ? readManifest(manifestPath!) : {};
  const dynamicPage = hasManifest ? manifest.documentAccess === "dynamic-page" : true;
  const workers = new Set<string>();
  const uis = new Set<string>();
  if (hasManifest) {
    const dir = dirname(manifestPath!);
    const main = manifestFile(dir, manifest.main);
    if (main) workers.add(main);
    const ui = manifest.ui;
    const uiEntries = typeof ui === "object" && ui !== null && !Array.isArray(ui) ? Object.values(ui) : [ui];
    for (const entry of uiEntries) {
      const file = manifestFile(dir, entry);
      if (file) uis.add(file);
    }
  }

  // Paths in findings: relative to the one folder given, else to cwd; absolute when outside it.
  let base = cwd;
  if (given.length === 1 && isDir(given[0]!)) base = given[0]!;
  try {
    base = realpathSync(base);
  } catch {
    // keep it as given
  }
  const display = (real: string) => {
    const rel = relative(base, real);
    const out = rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel : real;
    return out.split(sep).join("/");
  };

  // Which files
  const files = new Map<string, { role: Role; text: string; page: boolean }>();
  const register = (path: string, named = false) => {
    let real: string;
    try {
      real = realpathSync(path);
    } catch {
      return;
    }
    const ext = extname(real).toLowerCase();
    const page = PAGE_EXTS.has(ext);
    if (!page && !CODE_EXTS.has(ext)) {
      // A file the caller named isn't dropped silently: they'd read the result as clean.
      if (named) skipped.push({ path: display(real), reason: "not a JS/TS or HTML file" });
      return;
    }
    if (files.has(real) || skipped.some((s) => s.path === display(real))) return;
    let text: string;
    try {
      text = normalizeNewlines(decoder.decode(readFileSync(real)));
    } catch (err) {
      skipped.push({ path: display(real), reason: errorReason(err) });
      return;
    }
    let role: Role;
    if (page || uis.has(real)) role = "ui";
    else if (workers.has(real)) role = "worker";
    else if (ext === ".tsx" || ext === ".jsx") role = "ui";
    else role = detectRole(scanText(text, "codeOnly"));
    files.set(real, { role, text, page });
  };

  const walk = (dir: string) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      skipped.push({ path: display(dir), reason: errorReason(err) });
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      // Judged on the path as walked, not where a symlink points.
      if (SKIP_DIRS.has(entry.name)) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) register(path);
      else if (entry.isSymbolicLink() && isFile(path)) register(path); // symlinked folders aren't followed
    }
  };

  for (const file of [...workers, ...uis]) register(file);
  for (const target of given) {
    if (isFile(target)) register(target, true);
    else if (isDir(target)) walk(target);
    else if (exists(target)) skipped.push({ path: display(target), reason: "not a file or folder" });
    else skipped.push({ path: display(target), reason: "ENOENT: no such file or directory" });
  }

  // Chunks, in real-path order
  const chunks: Chunk[] = [];
  const projectFiles: ProjectFile[] = [];
  for (const real of [...files.keys()].sort()) {
    const { role, text, page } = files.get(real)!;
    const path = display(real);
    if (page) {
      for (const script of extractScripts(text)) chunks.push({ path, role: "ui", firstLine: script.firstLine, text: script.text });
    } else {
      chunks.push({ path, role, firstLine: 1, text });
      projectFiles.push({ role, text });
    }
  }
  return { chunks, projectFiles, dynamicPage, skipped, checked: files.size };
}
