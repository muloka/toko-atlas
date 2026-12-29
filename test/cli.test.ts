import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packageRoot } from "../src/paths.ts";

const CLI = join(packageRoot(), "dist", "src", "cli.js");
// Without TOKO_ATLAS_LOG unless a test sets it, so the tests never write to a log you've turned on.
const { TOKO_ATLAS_LOG: _ignored, ...baseEnv } = process.env;
const run = (args: string[], input?: string, env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [CLI, ...args], { cwd: packageRoot(), input, encoding: "utf8", env: { ...baseEnv, ...env } });

test("check <folder> --json gives the case's findings and exits 1", () => {
  const r = run(["check", "spec/fixtures/role-detection", "--json"]);
  assert.equal(r.status, 1, r.stderr);
  const expected = JSON.parse(readFileSync(join(packageRoot(), "spec/fixtures/role-detection/expected.json"), "utf8"));
  const out = JSON.parse(r.stdout);
  assert.equal(out.findings.length, 8);
  assert.deepEqual(
    out.findings.map(({ id, rule, path, line }: Record<string, unknown>) => ({ id, rule, path, line })),
    expected.findings,
  );
  assert.deepEqual(out.skipped, []);
});

test("check on a clean folder exits 0 and prints nothing", () => {
  const r = run(["check", "vendor/field-notes/rules/fixtures/clean-plugin"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "");
});

test("without dynamic-page, a deprecated call is still a typings finding", () => {
  const r = run(["check", "spec/fixtures/manifest-unreadable"]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(
    r.stdout,
    "code.js:1: [deprecated-api] `figma.getNodeById` is deprecated in @figma/plugin-typings 1.143.0; use `PluginAPI.getNodeByIdAsync` instead.\n",
  );
});

test("check - reads a code string from stdin", () => {
  const r = run(["check", "-"], "figma.getNodeById(id)");
  assert.equal(r.status, 1, r.stderr);
  const [first] = r.stdout.split("\n");
  assert.ok(first!.startsWith("<code>:1: [dynamic-page-sync-api]"), first);
  assert.ok(
    first!.endsWith(
      "(see https://github.com/muloka/figma-plugin-field-notes/blob/v5.23.0/notes/dynamic-page-and-events.md#sync-lookup-page-and-style-apis-throw-under-documentaccess-dynamic-page)",
    ),
    first,
  );
});

test("a typings finding has no link", () => {
  const r = run(["check"], "const v = figma.variables.getVariableByName('x');");
  assert.equal(r.status, 1, r.stderr);
  assert.equal(
    r.stdout,
    "<code>:1: [unknown-api] `figma.variables.getVariableByName` isn't in @figma/plugin-typings 1.143.0: VariablesAPI has no member `getVariableByName`.\n",
  );
});

test("a call that will throw under dynamic-page is labelled throws-under-dynamic-page", () => {
  const r = run(["check"], "const v = figma.variables.getVariableById(id);");
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stdout.startsWith("<code>:1: [throws-under-dynamic-page] `figma.variables.getVariableById` throws when"), r.stdout);
});

test("lookup says when a member, or one overload, throws under dynamic-page", () => {
  const member = run(["lookup", "figma.variables.getVariableById"]);
  assert.equal(member.stdout.split("\n")[0], "VariablesAPI.getVariableById  [method, deprecated, throws under dynamic-page]");
  const overload = run(["lookup", "figma.variables.createVariable"]);
  assert.match(overload.stdout, /\(deprecated overload; throws under dynamic-page\)/);
  assert.doesNotMatch(run(["lookup", "figma.getSlideGrid"]).stdout, /throws/);
});

test("a script that doesn't parse exits 1 with a syntax-error finding", () => {
  const r = run(["check"], "const x = ;\n");
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stdout.startsWith("<code>:1: [syntax-error] The script doesn't parse as JavaScript"), r.stdout);
});

test("check exits 2 when the script on stdin is empty: nothing was checked", () => {
  for (const args of [["check"], ["check", "-"]]) {
    for (const input of ["", "\n  \n"]) {
      const r = run(args, input);
      assert.equal(r.status, 2, JSON.stringify({ args, input }));
      assert.equal(r.stdout, "");
      assert.match(r.stderr, /empty/);
    }
  }
  // A script that is only comments was checked, and is clean.
  assert.equal(run(["check"], "// only a comment\n").status, 0);
});

test("check on a path that doesn't exist exits 2", () => {
  const r = run(["check", "does/not/exist"]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /does\/not\/exist/);
});

test("lookup exits 1 when a name is missing", () => {
  const r = run(["lookup", "figma.variables.getVariableByName"]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /VariablesAPI has no member `getVariableByName`/);
  assert.equal(run(["lookup", "figma.variables.setBoundVariableForPaint"]).status, 0);
});

test("search joins its words into one question", () => {
  const r = run(["search", "load", "a", "font"]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.split("\n")[0]!.startsWith("PluginAPI.loadFontAsync"), r.stdout);
});

test("search shows warnings, and --json gives summaries and warnings", () => {
  assert.match(
    run(["search", "bind", "a", "variable", "to", "a", "fill", "color"]).stdout,
    /^  ! field-notes rule paint-bound-variable is about this API/m,
  );
  const hits = JSON.parse(run(["search", "--json", "load", "a", "font"]).stdout);
  const api = hits.filter((h: any) => h.kind !== "entry");
  assert.ok(api.length > 0);
  assert.ok(api.every((h: any) => typeof h.summary === "string" && Array.isArray(h.warnings) && Array.isArray(h.notes)));
  const none = run(["search", "zzqxv"]);
  assert.equal(none.status, 0);
  assert.equal(none.stdout, 'Nothing matches "zzqxv".\n');
});

test("lookup --json gives guide URLs once, not slugs on the decl", () => {
  const [r] = JSON.parse(run(["lookup", "--json", "TextNode.setRangeFontName"]).stdout);
  assert.deepEqual(r.guides, ["https://developers.figma.com/docs/plugins/working-with-text"]);
  assert.equal(r.decl.guides, undefined);
});

test("search --json gives guide URLs on every hit", () => {
  const hits = JSON.parse(run(["search", "--json", "bind", "a", "variable", "to", "a", "fill", "color"]).stdout);
  const api = hits.filter((h: any) => h.kind !== "entry");
  assert.ok(api.every((h: any) => Array.isArray(h.guides)));
  assert.ok(api.some((h: any) => h.guides.includes("https://developers.figma.com/docs/plugins/working-with-variables")));
});

test("search: an entry can come first, and --json gives an entry exactly key, kind, score, title and url", () => {
  const key =
    "notes/sandbox-and-loader.md#development-plugins-re-read-manifestjson-and-their-files-on-every-run-an-open-one-restarts-only-with-hot-reload";
  const text = run(["search", "hot", "reload"]).stdout;
  assert.ok(text.startsWith("field notes: Development plugins re-read manifest.json"), text);
  const [first] = JSON.parse(run(["search", "--json", "hot", "reload"]).stdout);
  assert.equal(first.key, key);
  assert.deepEqual(Object.keys(first).sort(), ["key", "kind", "score", "title", "url"]);
});

test("search --json marks named results, and only them", () => {
  const hits = JSON.parse(run(["search", "--json", "figma.on", "and", "figma.off"]).stdout);
  const named = hits.filter((h: any) => h.named === true);
  assert.deepEqual(named.map((h: any) => h.key), ["PluginAPI.on", "PluginAPI.off"]);
  assert.ok(named.every((h: any) => h.kind === "member" && typeof h.summary === "string"));
  assert.ok(hits.filter((h: any) => h.named !== true).every((h: any) => !Object.hasOwn(h, "named")));
});

test("search on only stop words says nothing matches and exits 0", () => {
  const r = run(["search", "how", "do", "I"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'Nothing matches "how do I".\n');
});

test("--help says search finds members, types and field-notes entries", () => {
  const help = run(["--help"]).stdout;
  assert.ok(help.includes("search <question...>   API members, types and field-notes entries for a plain-language question"), help);
});

test("usage errors exit 2", () => {
  assert.equal(run([]).status, 2);
  assert.equal(run(["frobnicate"]).status, 2);
  assert.equal(run(["lookup"]).status, 2);
  assert.equal(run(["search"]).status, 2);
  assert.equal(run(["check", "--nope"]).status, 2);
  for (const args of [["mcp", "extra"], ["mcp", "--json"]]) {
    const r = run(args);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /mcp takes no arguments or options/);
  }
  assert.equal(run(["--help"]).status, 0);
});

test("check exits 2 when a named file couldn't be checked, after printing what it found", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-cli-"));
  writeFileSync(join(dir, "script.txt"), "figma.getNodeById(1)");
  writeFileSync(join(dir, "code.js"), "figma.getStyleById(1)");
  const r = spawnSync(process.execPath, [CLI, "check", "script.txt", "code.js"], { cwd: dir, encoding: "utf8", env: baseEnv });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /^code\.js:1: \[dynamic-page-sync-api\]/);
  assert.match(r.stderr, /skipped: script\.txt \(not a JS\/TS or HTML file\)/);
});

test("check exits 2 when there was nothing to check", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-cli-"));
  writeFileSync(join(dir, "README.md"), "# hi");
  const r = run(["check", dir]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no JS\/TS or HTML files/);
});

test("--manifest with a script on stdin is a usage error", () => {
  const r = run(["check", "--manifest", "spec/fixtures/manifest-unreadable/manifest.json"], "figma.getNodeById(1)");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--manifest/);
});

// The usage log (TOKO_ATLAS_LOG): what agents asked, for stage 2's test set.

const logFile = () => join(mkdtempSync(join(tmpdir(), "atlas-log-")), "usage.jsonl");
const logLines = (file: string) => readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));

test("with TOKO_ATLAS_LOG, search logs the question and its results", () => {
  const file = logFile();
  assert.equal(run(["search", "load", "a", "font"], undefined, { TOKO_ATLAS_LOG: file }).status, 0);
  const [entry, ...rest] = logLines(file);
  assert.deepEqual(rest, []);
  assert.equal(entry.command, "search");
  assert.equal(entry.via, "cli");
  assert.ok(!("client" in entry), "only MCP lines have a client");
  assert.equal(entry.question, "load a font");
  assert.equal(entry.results[0], "PluginAPI.loadFontAsync");
  assert.equal(entry.results.length, 7);
  assert.ok(entry.results.some((k: string) => k.startsWith("notes/")), entry.results.join(", "));
  assert.equal(entry.typings, "1.143.0");
  assert.ok(!Number.isNaN(Date.parse(entry.time)));
});

test("with TOKO_ATLAS_LOG, lookup logs one line per name, with what it found", () => {
  const file = logFile();
  run(["lookup", "figma.loadFontAsync()", "figma.variables.getVariableByName", "node.setBoundVariable"], undefined, { TOKO_ATLAS_LOG: file });
  assert.ok(logLines(file).every((e) => e.via === "cli"));
  assert.deepEqual(
    logLines(file).map(({ command, query, result, key, keys, missingOn }) => ({ command, query, result, key, keys, missingOn })),
    [
      { command: "lookup", query: "figma.loadFontAsync()", result: "member", key: "PluginAPI.loadFontAsync", keys: undefined, missingOn: undefined },
      { command: "lookup", query: "figma.variables.getVariableByName", result: "missing", key: undefined, keys: undefined, missingOn: "VariablesAPI" },
      { command: "lookup", query: "node.setBoundVariable", result: "candidates", key: undefined, keys: ["SceneNodeMixin.setBoundVariable", "TextStyle.setBoundVariable"], missingOn: undefined },
    ],
  );
});

test("with TOKO_ATLAS_LOG, check logs finding ids and lines, never the code", () => {
  const file = logFile();
  const code = "const secretMarker = 1;\nfigma.getNodeById('1:2');";
  run(["check"], code, { TOKO_ATLAS_LOG: file });
  const [entry] = logLines(file);
  assert.equal(entry.via, "cli");
  assert.deepEqual(
    { command: entry.command, input: entry.input, checked: entry.checked, skipped: entry.skipped, findings: entry.findings },
    { command: "check", input: "code", checked: 1, skipped: 0, findings: [{ id: "sync-get-node-by-id", line: 2 }] },
  );
  assert.ok(!readFileSync(file, "utf8").includes("secretMarker"));
});

test("a log that can't be written doesn't change the result", () => {
  const r = run(["search", "load", "a", "font"], undefined, { TOKO_ATLAS_LOG: "/dev/null/usage.jsonl" });
  assert.equal(r.status, 0);
  assert.equal(r.stderr, "");
  assert.ok(r.stdout.startsWith("PluginAPI.loadFontAsync"));
});
