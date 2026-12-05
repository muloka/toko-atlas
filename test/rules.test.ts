import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dataPath } from "../src/paths.ts";
import { loadRules, RuleFileError } from "../src/rules/load.ts";
import { runRules } from "../src/rules/run.ts";
import type { ProjectFile } from "../src/rules/types.ts";
import type { Role } from "../src/types.ts";

const ruleFile = () => JSON.parse(readFileSync(dataPath("lint-rules.json"), "utf8"));
const rules = loadRules(ruleFile());

function run(
  text: string,
  opts: { role?: Role; dynamicPage?: boolean; projectFiles?: ProjectFile[]; firstLine?: number } = {},
) {
  const role = opts.role ?? "worker";
  return runRules({ path: "code.js", role, firstLine: opts.firstLine ?? 1, text }, rules, {
    dynamicPage: opts.dynamicPage ?? true,
    projectFiles: opts.projectFiles ?? [{ role, text }],
  });
}
const ids = (findings: { id: string }[]) => findings.map((f) => f.id);
const filler = (n: number) => "foo();\n".repeat(n);

// Loading

test("loads the 18 rules of the pinned rule file", () => {
  assert.equal(rules.length, 18);
  assert.ok(rules.every((r) => r.regex.flags.includes("g")));
  assert.ok(rules.find((r) => r.id === "import-loader-scanner")!.regex.flags.includes("m"));
});

test("rejects an unknown schemaVersion", () => {
  assert.throws(() => loadRules({ ...ruleFile(), schemaVersion: 2 }), RuleFileError);
});

test("rejects an unknown guard kind", () => {
  const doc = ruleFile();
  const rule = doc.rules.find((r: { guard: unknown }) => r.guard !== null);
  rule.guard.kind = "skipIfSomethingNew";
  assert.throws(() => loadRules(doc), (err: unknown) => err instanceof RuleFileError && /skipIfSomethingNew/.test(err.message));
});

test("rejects a missing or unexpected rule key", () => {
  const missing = ruleFile();
  delete missing.rules[0].scan;
  assert.throws(() => loadRules(missing), RuleFileError);
  const extra = ruleFile();
  extra.rules[0].severity = "high";
  assert.throws(() => loadRules(extra), RuleFileError);
});

test("rejects a pattern that doesn't compile", () => {
  const doc = ruleFile();
  doc.rules[0].pattern = "(unclosed";
  assert.throws(() => loadRules(doc), RuleFileError);
});

// Matching and messages

test("lines count from the chunk's first line", () => {
  const found = run("\n\nfigma.getNodeById('1:2');", { firstLine: 10 });
  assert.deepEqual(
    found.map(({ id, line, source, note }) => ({ id, line, source, note })),
    [{ id: "sync-get-node-by-id", line: 12, source: "field-notes", note: "notes/dynamic-page-and-events.md" }],
  );
});

test("a message fills in its capture", () => {
  const [f] = run("node.setBoundVariable('strokes', v);");
  assert.equal(f!.id, "paint-bound-variable");
  assert.ok(f!.message.startsWith("setBoundVariable('strokes', ...)"), f!.message);
});

test("a message keeps braces that aren't placeholders", () => {
  const [f] = run("parent.postMessage({ type: 'x' }, '*');", { role: "ui" });
  assert.equal(f!.id, "ui-unwrapped-postmessage");
  assert.ok(f!.message.includes("{ pluginMessage: ... }"), f!.message);
});

// Guards

test("skipIfReceiverAssignedAbove: an assignment up to 25 lines above skips the read", () => {
  const assign = "x.mainComponent = { id: 1 };\n";
  assert.deepEqual(ids(run(assign + filler(24) + "use(x.mainComponent);")), []);
  assert.deepEqual(ids(run(assign + filler(25) + "use(x.mainComponent);")), ["sync-main-component-read"]);
});

test("skipIfReceiverAssignedAbove: no captured receiver is always reported", () => {
  const code = "getInst().mainComponent = { id: 1 };\nuse(getInst().mainComponent);";
  assert.deepEqual(ids(run(code)), ["sync-main-component-read"]);
});

test("skipIfTextWithinLinesAbove: figma.mixed up to 6 lines above skips", () => {
  const guard = "if (t.fontName === figma.mixed) return;\n";
  const load = "figma.loadFontAsync(t.fontName);";
  assert.deepEqual(ids(run(guard + filler(5) + load)), []);
  assert.deepEqual(ids(run(guard + filler(6) + load)), ["mixed-font-load-direct"]);
});

test("skipIfCaptureMatches: a valid namespace skips", () => {
  assert.deepEqual(ids(run("node.setSharedPluginData('ns1', 'k', 'v');")), []);
  assert.deepEqual(ids(run("node.setSharedPluginData('a-b', 'k', 'v');")), ["shared-namespace-invalid"]);
});

test("skipIfProjectMatches: loadAllPagesAsync in a worker file skips", () => {
  const code = "figma.on('documentchange', f);";
  assert.deepEqual(ids(run(code)), ["documentchange-without-loadall"]);
  const withLoad: ProjectFile[] = [
    { role: "worker", text: code },
    { role: "worker", text: "await figma.loadAllPagesAsync();" },
  ];
  assert.deepEqual(ids(run(code, { projectFiles: withLoad })), []);
  const inUiOnly: ProjectFile[] = [
    { role: "worker", text: code },
    { role: "ui", text: "figma.loadAllPagesAsync();" },
  ];
  assert.deepEqual(ids(run(code, { projectFiles: inUiOnly })), ["documentchange-without-loadall"]);
});

test("skipIfObjectLiteralContains: pluginMessage inside the balanced literal skips", () => {
  assert.deepEqual(ids(run("parent.postMessage({ data: { pluginMessage: 1 } }, '*');", { role: "ui" })), []);
  assert.deepEqual(ids(run("parent.postMessage({ type: 'x' }, '*');", { role: "ui" })), ["ui-unwrapped-postmessage"]);
});

test("skipIfObjectLiteralContains: an unclosed literal takes the next 240 characters", () => {
  const near = "parent.postMessage({ " + "x".repeat(200) + " pluginMessage";
  const far = "parent.postMessage({ " + "x".repeat(240) + " pluginMessage";
  assert.deepEqual(ids(run(near, { role: "ui" })), []);
  assert.deepEqual(ids(run(far, { role: "ui" })), ["ui-unwrapped-postmessage"]);
});

// Gating

test("dynamicPageOnly rules don't run without dynamic-page", () => {
  assert.deepEqual(ids(run("figma.getNodeById('1:2');", { dynamicPage: false })), []);
});

test("ui rules don't run on a worker chunk, and both gets both", () => {
  assert.deepEqual(ids(run("localStorage.setItem('a', 'b');", { role: "worker" })), []);
  assert.deepEqual(ids(run("localStorage.setItem('a', 'b');", { role: "ui" })), ["ui-web-storage"]);
  assert.deepEqual(
    ids(run("localStorage.setItem('a', 'b');\nfigma.getNodeById('1:2');", { role: "both" })),
    ["sync-get-node-by-id", "ui-web-storage"],
  );
});
