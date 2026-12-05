// Builds a member-level index (Type.member -> signature + JSDoc) from plugin-api.d.ts.
const ts = require(process.argv[2]);
const fs = require("fs");
const src = fs.readFileSync(process.argv[3], "utf8");
const sf = ts.createSourceFile("p.d.ts", src, ts.ScriptTarget.Latest, true);
const index = {};
let types = 0, members = 0, documented = 0;
const doc = (n) => (n.jsDoc || []).map((d) => src.slice(d.pos, d.end)).join("\n")
  .replace(/^\s*\/\*\*|\*\/\s*$/g, "").replace(/^\s*\* ?/gm, "").trim();
function visit(n) {
  if ((ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) && n.name) {
    types++;
    const t = n.name.text;
    index[t] = { kind: ts.SyntaxKind[n.kind], doc: doc(n) };
    if (ts.isInterfaceDeclaration(n)) for (const m of n.members) {
      if (!m.name) continue; members++;
      const d = doc(m); if (d) documented++;
      index[t + "." + m.name.getText(sf)] = { sig: m.getText(sf).replace(/\/\*\*[\s\S]*?\*\//g, "").trim().slice(0, 400), doc: d };
    }
  }
  ts.forEachChild(n, visit);
}
visit(sf);
const json = JSON.stringify(index);
console.log({ types, members, documented, indexKB: Math.round(json.length / 1024) });
for (const k of ["InstanceNode.mainComponent", "PluginAPI.getNodeById", "SceneNodeMixin.setBoundVariable", "VariablesAPI.setBoundVariableForPaint"]) {
  const e = index[k]; console.log("\n## " + k + "\n" + (e ? (e.sig + "\n" + e.doc).slice(0, 700) : "(not found)"));
}
