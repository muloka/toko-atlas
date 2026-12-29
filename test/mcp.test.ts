// The MCP server end to end: `toko-atlas mcp` as a child process, spoken to in newline-delimited JSON-RPC over stdio.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { loadIndex } from "../src/index/load.ts";
import { packageRoot } from "../src/paths.ts";

const CLI = join(packageRoot(), "dist", "src", "cli.js");
const { TOKO_ATLAS_LOG: _ignored, ...baseEnv } = process.env;
const pkg = JSON.parse(readFileSync(join(packageRoot(), "package.json"), "utf8"));

function withTimeout<T>(promise: Promise<T>, ms: number, what: () => string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(what())), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Sends the messages, waits until every request has an answer (the server may answer out of order, so answers are
 * matched by id), then closes stdin and waits for the server to exit.
 */
async function session(messages: Record<string, unknown>[], env: Record<string, string>) {
  const child = spawn(process.execPath, [CLI, "mcp"], { cwd: packageRoot(), env: { ...baseEnv, ...env } });
  const ids = new Set(messages.filter((m) => "id" in m).map((m) => m.id as number));
  const byId = new Map<number, any>();
  const lines: string[] = [];
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  const closed = new Promise<number | null>((resolve) => child.on("close", (code) => resolve(code)));
  const answered = new Promise<void>((resolve) => {
    createInterface({ input: child.stdout }).on("line", (line) => {
      lines.push(line);
      try {
        const message = JSON.parse(line);
        if (ids.has(message.id)) byId.set(message.id, message);
      } catch {
        // Not JSON: the stdout test reports it.
      }
      if ([...ids].every((id) => byId.has(id))) resolve();
    });
  });
  for (const m of messages) child.stdin.write(JSON.stringify(m) + "\n");
  await withTimeout(Promise.race([answered, closed]), 10_000, () => `no answer to every request; stderr: ${stderr}`);
  child.stdin.end();
  const code = await withTimeout(closed, 10_000, () => "the server didn't exit after stdin closed");
  return { byId, lines, code, stderr };
}

const call = (id: number, name: string, args: Record<string, unknown>) => ({
  jsonrpc: "2.0",
  id,
  method: "tools/call",
  params: { name, arguments: args },
});

const logFile = join(mkdtempSync(join(tmpdir(), "atlas-mcp-")), "usage.jsonl");
const s = await session(
  [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", title: "Test Client", version: "0" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    call(3, "atlas_lookup", { names: ["figma.loadFontAsync"] }),
    call(4, "atlas_search", { question: "load a font" }),
    call(5, "atlas_check", { code: "figma.getNodeById('1:2')" }),
    call(6, "atlas_check", { path: [] }),
    call(7, "atlas_lookup", { names: [""] }),
  ],
  { TOKO_ATLAS_LOG: logFile },
);
const result = (id: number) => s.byId.get(id)?.result;
const text = (id: number): string => result(id)?.content?.[0]?.text ?? "";

test("the server says who it is", () => {
  assert.deepEqual(result(1)?.serverInfo, { name: "toko-atlas", version: pkg.version }, s.stderr);
});

test("the server tells clients to check scripts before running them", () => {
  const instructions: string = result(1)?.instructions ?? "";
  assert.match(instructions, /atlas_check/);
  assert.match(instructions, /figma_execute or any other Figma bridge/);
  assert.match(instructions, /every finding except \[deprecated-api\]/);
});

test("it lists three read-only tools with plain object schemas", () => {
  const tools: any[] = result(2)?.tools ?? [];
  assert.deepEqual(tools.map((t) => t.name).sort(), ["atlas_check", "atlas_lookup", "atlas_search"]);
  for (const t of tools) {
    assert.equal(t.inputSchema.type, "object", t.name);
    for (const union of ["anyOf", "oneOf", "allOf"]) assert.equal(t.inputSchema[union], undefined, `${t.name} ${union}`);
    assert.equal(t.annotations?.readOnlyHint, true, t.name);
  }
  const description = (name: string): string => tools.find((t) => t.name === name).description;
  assert.ok(description("atlas_lookup").includes(`@figma/plugin-typings ${loadIndex().meta.typings}`));
  assert.ok(description("atlas_check").includes("[deprecated-api]"));
  assert.ok(description("atlas_check").includes("figma_execute"));
  // Some findings fail only sometimes, such as mixed-font-load on text with one style.
  assert.ok(description("atlas_check").includes("can fail at runtime"));
  // The same script gets different findings as code and as a path, so the description says which to use.
  assert.match(description("atlas_check"), /saved bridge script as `code`, not `path`.*\[import-loader-regex\]/);
  // Agents pick tools by description: atlas_search's says what it finds now, and no longer than before (274).
  const search = description("atlas_search");
  for (const words of ["field-notes entries", "types", "up to 7"]) assert.ok(search.includes(words), `${words}: ${search}`);
  assert.ok(search.length <= 274, `${search.length} characters`);
});

test("each tool answers as the command line does", () => {
  assert.ok(text(3).startsWith("PluginAPI.loadFontAsync"), text(3));
  assert.ok(text(4).split("\n")[0]!.startsWith("PluginAPI.loadFontAsync"), text(4));
  assert.ok(text(5).startsWith("<code>:1: [dynamic-page-sync-api]"), text(5));
  for (const id of [3, 4, 5]) assert.equal(result(id)?.isError, undefined, `id ${id}`);
});

test("empty input is an error, and the server keeps answering", () => {
  assert.equal(result(6)?.isError, true, JSON.stringify(result(6)));
  assert.equal(result(7)?.isError, true, JSON.stringify(result(7)));
  for (const id of [3, 4, 5]) assert.ok(result(id), `id ${id} answered`);
});

test("stdout carries only JSON-RPC, and closing stdin ends the server with 0", () => {
  assert.ok(s.lines.length > 0);
  for (const line of s.lines) assert.equal(JSON.parse(line).jsonrpc, "2.0", line);
  assert.equal(s.code, 0, s.stderr);
});

const logged = (file: string) => readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));

test("calls are logged with via mcp, and the name and version the client gave when it connected", () => {
  const client = { name: "test", version: "0" };
  assert.deepEqual(
    logged(logFile).map(({ command, via, client }) => ({ command, via, client })),
    [
      { command: "lookup", via: "mcp", client },
      { command: "search", via: "mcp", client },
      { command: "check", via: "mcp", client },
    ],
  );
});

test("on protocol 2026-07-28, which has no handshake, each call is logged with the client it names, if any", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "atlas-mcp-")), "usage.jsonl");
  const from = (request: ReturnType<typeof call>, clientInfo?: Record<string, string>) => ({
    ...request,
    params: {
      ...request.params,
      _meta: {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientCapabilities": {},
        ...(clientInfo ? { "io.modelcontextprotocol/clientInfo": clientInfo } : {}),
      },
    },
  });
  const { byId, stderr } = await session(
    [
      from(call(1, "atlas_lookup", { names: ["figma.loadFontAsync"] }), { name: "one", title: "Client One", version: "1.2.3" }),
      from(call(2, "atlas_search", { question: "load a font" }), { name: "two", version: "4" }),
      from(call(3, "atlas_check", { code: "figma.getNodeById('1:2')" })),
    ],
    { TOKO_ATLAS_LOG: file },
  );
  for (const id of [1, 2, 3]) assert.ok(byId.get(id)?.result, `id ${id}: ${JSON.stringify(byId.get(id))} ${stderr}`);
  const entries = logged(file);
  assert.deepEqual(entries.map((e) => [e.command, e.client]), [
    ["lookup", { name: "one", version: "1.2.3" }],
    ["search", { name: "two", version: "4" }],
    ["check", undefined],
  ]);
  assert.ok(!("client" in entries[2]), JSON.stringify(entries[2]));
});

test("the command-line commands don't load the SDK", () => {
  const dist = join(packageRoot(), "dist", "src");
  const files = readdirSync(dist, { recursive: true }).map(String).filter((f) => f.endsWith(".js"));
  assert.ok(files.includes("mcp.js"));
  for (const f of files.filter((f) => f !== "mcp.js")) {
    const js = readFileSync(join(dist, f), "utf8");
    assert.ok(!js.includes("@modelcontextprotocol"), f);
    assert.doesNotMatch(js, /from "zod"/, f);
  }
  const cli = readFileSync(join(dist, "cli.js"), "utf8");
  assert.ok(cli.includes('import("./mcp.js")'));
  assert.doesNotMatch(cli, /^import [^\n]*from "\.\/mcp\.js"/m);
});
