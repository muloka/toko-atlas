// Prototype lookup over the index build-index.mjs writes.
// Queries: "figma.a.b", "Type.member" (inherited members resolve), "Type", or a bare member/substring.
// Usage: node lookup.mjs <index.json> <query> [query...]
import { readFileSync } from "node:fs";

const [indexPath, ...queries] = process.argv.slice(2);
const { types, decls, globals } = JSON.parse(readFileSync(indexPath, "utf8"));
const lower = (s) => s.toLowerCase();
const typeKey = (name) => Object.keys(types).find((k) => lower(k) === lower(name));

function describe(owner, member, via) {
	const d = decls[`${owner}.${member}`];
	const head = `${via ?? owner}.${member}` + (via && via !== owner ? `  (declared in ${owner})` : "");
	const flags = [d.deprecated && "DEPRECATED", d.readonly && "readonly"].filter(Boolean).join(", ");
	const sigs = d.signatures.map((s) => "  " + s.text + (s.deprecated && !d.deprecated ? "   <- deprecated overload" : ""));
	return [head + (flags ? `  [${flags}]` : ""), ...sigs, d.doc ? "  " + d.doc.replace(/\n/g, "\n  ") : "  (no doc)"].join("\n");
}

function resolveMember(typeName, member) {
	const t = types[typeName];
	if (!t || t.kind !== "interface") return null;
	const name = Object.keys(t.members).find((m) => lower(m) === lower(member));
	return name ? { owner: t.members[name], member: name } : null;
}

function lookup(q) {
	const parts = q.split(".");
	// figma.x.y: walk from the global's interface through typeRef properties.
	if (globals[parts[0]]) {
		let cur = globals[parts[0]];
		for (let i = 1; i < parts.length; i++) {
			const hit = resolveMember(cur, parts[i]);
			if (!hit) return `${q}: no member "${parts[i]}" on ${cur}`;
			if (i === parts.length - 1) return describe(hit.owner, hit.member, parts.slice(0, i).join(".") + ` (${cur})`);
			cur = decls[`${hit.owner}.${hit.member}`].typeRef;
			if (!cur) return `${q}: ${parts.slice(0, i + 1).join(".")} isn't a plain interface reference`;
		}
		return `${q} is ${cur} (${Object.keys(types[cur].members).length} members)`;
	}
	if (parts.length === 2) {
		const tk = typeKey(parts[0]);
		const hit = tk && resolveMember(tk, parts[1]);
		if (hit) return describe(hit.owner, hit.member, tk);
	}
	const tk = typeKey(q);
	if (tk) {
		const t = types[tk];
		if (t.kind === "type") return `${tk} = ${t.definition}\n  ${t.doc || "(no doc)"}`;
		const own = Object.entries(t.members).filter(([, o]) => o === tk).map(([m]) => m);
		return `${tk}: ${Object.keys(t.members).length} members (${own.length} own), extends ${t.extends.join(", ") || "nothing"}\n  ${t.doc ? t.doc.split("\n")[0] : "(no doc)"}`;
	}
	// "x.member" with an unknown receiver (e.g. a variable name): search the member.
	if (parts.length === 2 && !typeKey(parts[0])) return lookup(parts[1]);
	// Bare member name, then substring: list declaring interfaces.
	const exact = Object.keys(decls).filter((k) => lower(k.split(".")[1]) === lower(q));
	const hits = exact.length ? exact : Object.keys(decls).filter((k) => lower(k).includes(lower(q)));
	if (!hits.length) return `${q}: nothing found`;
	return `${q}: ${hits.length} declaration(s)\n` + hits.slice(0, 8).map((k) => "  " + k + (decls[k].deprecated ? "  [DEPRECATED]" : "")).join("\n") + (hits.length > 8 ? `\n  … ${hits.length - 8} more` : "");
}

for (const q of queries) {
	const t0 = performance.now();
	const out = lookup(q);
	console.log(`\n### ${q}  (${(performance.now() - t0).toFixed(2)} ms)\n${out.length > 900 ? out.slice(0, 900) + " …" : out}`);
}
