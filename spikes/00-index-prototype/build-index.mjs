// Prototype: index @figma/plugin-typings with ts-morph.
// Each declaration is stored once ("Declaring.member" -> signature + JSDoc), and
// each interface keeps a flattened map of every member it has, inherited ones
// included, pointing at the interface that declares it.
// Usage: node build-index.mjs <ts-morph-deps-dir> <plugin-api.d.ts> <out.json>
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const [depsDir, dtsPath, outPath] = process.argv.slice(2);
const require = createRequire(join(depsDir, "package.json"));
const { Project, Node, SyntaxKind, ts } = require("ts-morph");

const t0 = performance.now();
const project = new Project({
	compilerOptions: { target: ts.ScriptTarget.ES2020, lib: ["lib.es2020.d.ts"], strict: true, noEmit: true },
	skipAddingFilesFromTsConfig: true,
});
const sf = project.addSourceFileAtPath(dtsPath);

function docOf(node) {
	if (!node || !Node.isJSDocable(node)) return { doc: "", deprecated: false };
	const docs = node.getJsDocs();
	return {
		doc: docs.map((d) => d.getInnerText().trim()).filter(Boolean).join("\n\n"),
		deprecated: docs.some((d) => d.getTags().some((t) => t.getTagName() === "deprecated")),
	};
}

// The interface or type alias a member declaration belongs to.
function ownerName(decl) {
	const iface = decl.getFirstAncestorByKind(SyntaxKind.InterfaceDeclaration);
	if (iface) return iface.getName();
	const alias = decl.getFirstAncestorByKind(SyntaxKind.TypeAliasDeclaration);
	return alias ? alias.getName() : null;
}

const decls = {}; // "Owner.member" -> entry
const types = {}; // TypeName -> { kind, doc, deprecated, extends, members: { member: owner } }

function addDecl(owner, name, declarations) {
	const key = `${owner}.${name}`;
	if (decls[key]) return;
	const first = declarations[0];
	// Each overload keeps its own doc and deprecation; the member is deprecated only if all are.
	const overloads = declarations.map((d) => {
		const { doc, deprecated } = docOf(d);
		return { text: d.getText().replace(/\s+/g, " ").trim(), ...(doc ? { doc } : {}), ...(deprecated ? { deprecated } : {}) };
	});
	const entry = {
		kind: Node.isMethodSignature(first) ? "method" : "property",
		signatures: overloads,
		doc: overloads.find((o) => o.doc && !o.deprecated)?.doc ?? overloads.find((o) => o.doc)?.doc ?? "",
	};
	if (overloads.every((o) => o.deprecated)) entry.deprecated = true;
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
	const members = {};
	for (const sym of iface.getType().getProperties()) {
		const declarations = sym.getDeclarations().filter((d) => Node.isPropertySignature(d) || Node.isMethodSignature(d));
		if (!declarations.length) continue;
		const owner = ownerName(declarations[0]) ?? name;
		addDecl(owner, sym.getName(), declarations);
		members[sym.getName()] = owner;
	}
	types[name] = { kind: "interface", doc, ...(deprecated ? { deprecated } : {}), extends: iface.getExtends().map((e) => e.getText()), members };
}
for (const alias of sf.getTypeAliases()) {
	const name = alias.getName();
	if (types[name]) continue;
	const { doc, deprecated } = docOf(alias);
	types[name] = { kind: "type", doc, ...(deprecated ? { deprecated } : {}), definition: alias.getTypeNode()?.getText().replace(/\s+/g, " ").slice(0, 600) };
}

const index = { source: "@figma/plugin-typings", globals: { figma: "PluginAPI" }, types, decls };
const json = JSON.stringify(index);
writeFileSync(outPath, json);

const declList = Object.values(decls);
const ifaces = Object.values(types).filter((t) => t.kind === "interface");
console.log(JSON.stringify({
	buildMs: Math.round(performance.now() - t0),
	interfaces: ifaces.length,
	typeAliases: Object.keys(types).length - ifaces.length,
	declarations: declList.length,
	documented: declList.filter((d) => d.doc).length,
	deprecated: declList.filter((d) => d.deprecated).length,
	mentionDynamicPage: declList.filter((d) => /dynamic-page/.test(d.doc)).length,
	flattenedMemberLinks: ifaces.reduce((n, t) => n + Object.keys(t.members).length, 0),
	jsonKB: Math.round(json.length / 1024),
	gzipKB: Math.round(gzipSync(json).length / 1024),
}, null, 2));
