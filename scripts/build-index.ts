// Builds data/api-index.json from @figma/plugin-typings and the pinned field-notes notes.
// Ported from spikes/00-index-prototype/build-index.mjs, with replacements, note links and meta added.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import MiniSearch from "minisearch";
import { Node, Project, SyntaxKind, ts, type JSDocableNode, type Node as TsNode } from "ts-morph";
import { readConfig } from "../src/config.ts";
import { resolveGuides } from "../src/guide-map.ts";
import type { ApiIndex, Decl, NoteEntry, NoteRef, Overload, TypeInfo } from "../src/index/types.ts";
import { entryLinks, parseNoteEntries } from "../src/notes.ts";
import { dataPath, packageRoot, vendorPath } from "../src/paths.ts";
import { SEARCH_OPTIONS, searchRecords, type SearchRecord } from "../src/search-options.ts";

const typingsDir = join(packageRoot(), "node_modules", "@figma", "plugin-typings");
const typingsVersion: string = JSON.parse(readFileSync(join(typingsDir, "package.json"), "utf8")).version;

const t0 = performance.now();
const project = new Project({
  compilerOptions: { target: ts.ScriptTarget.ES2020, lib: ["lib.es2020.d.ts"], strict: true, noEmit: true },
  skipAddingFilesFromTsConfig: true,
});
const sf = project.addSourceFileAtPath(join(typingsDir, "plugin-api.d.ts"));

function jsDocs(node: TsNode) {
  return Node.isJSDocable(node) ? (node as unknown as JSDocableNode).getJsDocs() : [];
}

function docOf(node: TsNode | undefined): { doc: string; deprecated: boolean; deprecatedText: string } {
  if (!node) return { doc: "", deprecated: false, deprecatedText: "" };
  const docs = jsDocs(node);
  const tags = docs.flatMap((d) => d.getTags()).filter((t) => t.getTagName() === "deprecated");
  return {
    doc: docs.map((d) => d.getInnerText().trim()).filter(Boolean).join("\n\n"),
    deprecated: tags.length > 0,
    deprecatedText: tags.map((t) => t.getText()).join("\n"),
  };
}

// The interface or type alias a member declaration belongs to.
function ownerName(decl: TsNode): string | null {
  const iface = decl.getFirstAncestorByKind(SyntaxKind.InterfaceDeclaration);
  if (iface) return iface.getName();
  const alias = decl.getFirstAncestorByKind(SyntaxKind.TypeAliasDeclaration);
  return alias ? alias.getName() : null;
}

/** The first {@link X} of a @deprecated text, with a bare X qualified to the owner. */
function replacementOf(owner: string, deprecatedText: string): string | undefined {
  const m = /\{@link\s+([^\s}|]+)/.exec(deprecatedText);
  if (!m) return undefined;
  return m[1]!.includes(".") ? m[1] : `${owner}.${m[1]}`;
}

// "This function will throw an exception if the plugin manifest contains `"documentAccess": "dynamic-page"`", and
// "Accessing this property will throw…". Not "read-only if the manifest contains…": that's a write, not a throw.
const THROWS_UNDER_DYNAMIC_PAGE = /\bwill throw\b[^.]*"documentAccess":\s*"dynamic-page"/;

// "If the manifest contains `"documentAccess": "dynamic-page"`, you must first call {@link PluginAPI.loadAllPagesAsync}
// to access this function." Not figma.on's "…to access this event": that's one event, not the method.
const NEEDS_LOAD_ALL_PAGES = /must first call \{@link PluginAPI\.loadAllPagesAsync\} to access this (?:function|property)/;

const decls: Record<string, Decl> = {};
const types: Record<string, TypeInfo> = {};

function addDecl(owner: string, name: string, declarations: TsNode[]) {
  const key = `${owner}.${name}`;
  if (decls[key]) return;
  const first = declarations[0]!;
  // Each overload keeps its own doc and deprecation; the member is deprecated only if all are.
  const docs = declarations.map(docOf);
  const overloads: Overload[] = declarations.map((d, i) => ({
    text: d.getText().replace(/\s+/g, " ").trim(),
    ...(docs[i]!.doc ? { doc: docs[i]!.doc } : {}),
    ...(docs[i]!.deprecated ? { deprecated: true as const } : {}),
    ...(docs[i]!.deprecated && THROWS_UNDER_DYNAMIC_PAGE.test(docs[i]!.deprecatedText) ? { throwsUnderDynamicPage: true as const } : {}),
  }));
  const entry: Decl = {
    kind: Node.isMethodSignature(first) ? "method" : "property",
    signatures: overloads,
    doc: overloads.find((o) => o.doc && !o.deprecated)?.doc ?? overloads.find((o) => o.doc)?.doc ?? "",
  };
  if (overloads.every((o) => o.deprecated)) {
    entry.deprecated = true;
    const replacement = docs.map((d) => replacementOf(owner, d.deprecatedText)).find(Boolean);
    if (replacement) entry.replacement = replacement;
    if (overloads.every((o) => o.throwsUnderDynamicPage)) entry.throwsUnderDynamicPage = true;
  }
  if (docs.every((d) => NEEDS_LOAD_ALL_PAGES.test(d.doc))) entry.needsLoadAllPages = true;
  const guides = resolveGuides(key, entry);
  if (guides.length) entry.guides = guides;
  if (Node.isPropertySignature(first)) {
    if (first.isReadonly()) entry.readonly = true;
    const tn = first.getTypeNode()?.getText();
    if (tn && /^[A-Za-z_]\w*$/.test(tn)) entry.typeRef = tn; // e.g. variables: VariablesAPI
  }
  decls[key] = entry;
}

for (const iface of sf.getInterfaces()) {
  const name = iface.getName();
  const { doc, deprecated } = docOf(iface);
  const members: Record<string, string> = {};
  for (const sym of iface.getType().getProperties()) {
    const declarations = sym.getDeclarations().filter((d) => Node.isPropertySignature(d) || Node.isMethodSignature(d));
    if (!declarations.length) continue;
    const owner = ownerName(declarations[0]!) ?? name;
    addDecl(owner, sym.getName(), declarations);
    members[sym.getName()] = owner;
  }
  types[name] = {
    kind: "interface",
    doc,
    ...(deprecated ? { deprecated: true as const } : {}),
    extends: iface.getExtends().map((e) => e.getText()),
    members,
  };
}
for (const alias of sf.getTypeAliases()) {
  const name = alias.getName();
  if (types[name]) continue;
  const { doc, deprecated } = docOf(alias);
  types[name] = {
    kind: "type",
    doc,
    ...(deprecated ? { deprecated: true as const } : {}),
    definition: alias.getTypeNode()?.getText().replace(/\s+/g, " ").slice(0, 600),
  };
}

const { fieldNotes } = readConfig();
const index: ApiIndex = {
  meta: { typings: typingsVersion, fieldNotes: { tag: fieldNotes.tag, commit: fieldNotes.commit } },
  globals: { figma: "PluginAPI" },
  types,
  decls,
  notes: [],
};

// Field-notes entries, and the declarations and types each one is about (its APIs line, or else its code spans).
const notesDir = vendorPath("field-notes", "notes");
const notes: NoteEntry[] = readdirSync(notesDir)
  .filter((f) => f.endsWith(".md"))
  .sort()
  .flatMap((f) => parseNoteEntries(`notes/${f}`, readFileSync(join(notesDir, f), "utf8")));
index.notes = notes;
const addRef = (holder: { notes?: NoteRef[] }, ref: NoteRef) => {
  holder.notes ??= [];
  if (!holder.notes.some((n) => n.note === ref.note && n.entry === ref.entry)) holder.notes.push(ref);
};
for (const entry of notes) {
  const links = entryLinks(entry, index);
  for (const { key, on } of links.decls) addRef(decls[key]!, { note: entry.note, entry: entry.entry, ...(on.length ? { on } : {}) });
  for (const name of links.types) addRef(types[name]!, { note: entry.note, entry: entry.entry });
}

const json = JSON.stringify(index);
mkdirSync(dirname(dataPath("api-index.json")), { recursive: true });
writeFileSync(dataPath("api-index.json"), json);

// The search index, prebuilt so search() only loads it.
const searchIndex = new MiniSearch<SearchRecord>(SEARCH_OPTIONS);
const records = searchRecords(index);
searchIndex.addAll(records);
const recordCount = (kind: SearchRecord["kind"]) => records.filter((r) => r.kind === kind).length;
const searchJson = JSON.stringify(searchIndex);
writeFileSync(dataPath("search-index.json"), searchJson);

const declList = Object.values(decls);
const ifaces = Object.values(types).filter((t) => t.kind === "interface");
console.log(
  `wrote data/api-index.json in ${Math.round(performance.now() - t0)} ms: ` +
    `${ifaces.length} interfaces, ${Object.keys(types).length - ifaces.length} type aliases, ` +
    `${declList.length} declarations (${declList.filter((d) => d.deprecated).length} deprecated), ` +
    `${notes.length} note entries linked to ${declList.filter((d) => d.notes).length} declarations ` +
    `and ${Object.values(types).filter((t) => t.notes).length} types, ` +
    `${Math.round(json.length / 1024)} KB; data/search-index.json ${Math.round(searchJson.length / 1024)} KB: ` +
    `${recordCount("member")} members, ${recordCount("type")} types and ${recordCount("entry")} entries`,
);
