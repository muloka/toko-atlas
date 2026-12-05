// Scores keyword search over the typings index: does a plain-language question
// find the right API? Compares MiniSearch with the prototype's substring match.
// Usage: node search-eval.mjs <deps-dir> <index.json>
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const [depsDir, indexPath] = process.argv.slice(2);
const MiniSearch = createRequire(join(depsDir, "package.json"))("minisearch");
const { decls } = JSON.parse(readFileSync(indexPath, "utf8"));

// One searchable record per declaration. camelCase names are split into words.
const words = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
const records = Object.entries(decls).map(([key, d]) => {
	const [owner, member] = key.split(".");
	return { id: key, member: words(member), owner: words(owner), doc: d.doc.slice(0, 600), deprecated: !!d.deprecated };
});

const STOP = new Set(["a", "an", "the", "to", "of", "in", "on", "for", "and", "or", "by", "from", "with", "is", "it", "this", "that", "be", "as", "at", "how", "do", "i", "can", "get", "set"]);
const t0 = performance.now();
const ms = new MiniSearch({
	fields: ["member", "owner", "doc"],
	storeFields: ["deprecated"],
	processTerm: (t) => { const w = t.toLowerCase(); return STOP.has(w) ? null : w; },
	searchOptions: { boost: { member: 4, owner: 1.5, doc: 1 }, prefix: true, fuzzy: 0.2 },
});
ms.addAll(records);
const buildMs = performance.now() - t0;
const serialized = JSON.stringify(ms);

// Question -> acceptable answers ("Owner.member").
const CASES = [
	["bind a variable to a fill", ["VariablesAPI.setBoundVariableForPaint"]],
	["load a font", ["PluginAPI.loadFontAsync"]],
	["main component of an instance", ["InstanceNode.getMainComponentAsync"]],
	["switch to another page", ["PluginAPI.setCurrentPageAsync"]],
	["export node as png", ["ExportMixin.exportAsync"]],
	["find node by id", ["PluginAPI.getNodeByIdAsync"]],
	["combine components into variants", ["PluginAPI.combineAsVariants"]],
	["store plugin data on a node", ["PluginDataMixin.setPluginData", "PluginDataMixin.setSharedPluginData"]],
	["create image from bytes", ["PluginAPI.createImage"]],
	["list local variables", ["VariablesAPI.getLocalVariablesAsync"]],
	["spacing between auto layout children", ["AutoLayoutMixin.itemSpacing"]],
	["add a link to text", ["NonResizableTextMixin.setRangeHyperlink", "BaseNonResizableTextMixin.setRangeHyperlink"]],
	["instance component properties", ["InstanceNode.setProperties", "InstanceNode.componentProperties"]],
	["load all pages", ["PluginAPI.loadAllPagesAsync"]],
];

function substringSearch(q) {
	const needle = q.toLowerCase().replace(/\s+/g, "");
	return Object.keys(decls).filter((k) => k.toLowerCase().includes(needle));
}

let top1 = 0, top3 = 0, sub = 0, qms = 0;
for (const [q, want] of CASES) {
	const s = performance.now();
	const hits = ms.search(q).filter((h) => !h.deprecated).slice(0, 5).map((h) => h.id);
	qms += performance.now() - s;
	const rank = hits.findIndex((h) => want.includes(h));
	if (rank === 0) top1++;
	if (rank >= 0 && rank < 3) top3++;
	if (substringSearch(q).some((h) => want.includes(h))) sub++;
	console.log(`${rank === 0 ? "1 " : rank > 0 && rank < 3 ? `${rank + 1} ` : "✗ "} ${q.padEnd(38)} -> ${hits.slice(0, 3).join(", ")}`);
}
console.log(JSON.stringify({
	cases: CASES.length,
	miniSearchTop1: top1,
	miniSearchTop3: top3,
	substringFound: sub,
	buildMs: Math.round(buildMs),
	avgQueryMs: +(qms / CASES.length).toFixed(2),
	serializedIndexKB: Math.round(serialized.length / 1024),
	serializedGzipKB: Math.round(gzipSync(serialized).length / 1024),
}, null, 2));
