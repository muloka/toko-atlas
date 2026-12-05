import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const RULES = [
  /\bfigma\.getNodeById\s*\(/, /\bfigma\.getStyleById\s*\(/, /\bfigma\.currentPage\s*=(?!=)/,
  /\bfigma\.getLocal(Paint|Text|Effect|Grid)Styles\s*\(/, /\.\s*(fill|stroke|effect|text|grid)StyleId\s*=(?!=)/,
];
const READ = /(?:\b([A-Za-z0-9_$]+))?\.\s*mainComponent\b(?!\s*Async|\s*=(?!=))/g;
const DTO = /\b([A-Za-z0-9_$]+)\.\s*mainComponent\s*=\s*\{/;
function scan(file) {
  const lines = readFileSync(file, "utf8").split("\n"); const out = []; const dto = {};
  lines.forEach((l, i) => {
    const t = l.trim(); if (/^(\/\/|\*|\/\*)/.test(t) || l.includes("dynamic-page-guard: allow")) return;
    const d = l.match(DTO); if (d) dto[d[1]] = i;
    for (const r of RULES) if (r.test(l)) out.push(`${file}:${i + 1}  ${t.slice(0, 110)}`);
    for (const m of l.matchAll(READ)) { const recv = m[1]; if (recv && dto[recv] !== undefined && i - dto[recv] <= 25) continue; out.push(`${file}:${i + 1}  [mainComponent] ${t.slice(0, 100)}`); }
  });
  return out;
}
const files = ["figma-desktop-bridge/code.js"];
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") && files.push(p); } })("src");
console.log(files.flatMap(scan).join("\n") || "clean");
