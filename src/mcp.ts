// `toko-atlas mcp`: the three tools over stdio, for Claude Code, Cursor and other MCP clients.
// cli.ts imports this file only for that command, so lookup, search and check never load the SDK.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { loadIndex } from "./index/load.ts";
import { packageRoot } from "./paths.ts";
import { checkTool, lookupTool, searchTool, type ToolText } from "./tools.ts";

// The tools only read: the index, and the files `atlas_check` is pointed at.
const annotations = { readOnlyHint: true, openWorldHint: false };

const toResult = ({ text, isError }: ToolText) => ({ content: [{ type: "text" as const, text }], ...(isError ? { isError } : {}) });

/** A new server with the three tools. serveStdio may ask for more than one per connection, so it's never reused. */
export function createServer(): McpServer {
  const { version } = JSON.parse(readFileSync(join(packageRoot(), "package.json"), "utf8")) as { version: string };
  const typings = `@figma/plugin-typings ${loadIndex().meta.typings}`;
  // Clients that show server instructions put these in the agent's context at the start of a session.
  const instructions =
    `Toko Atlas checks Figma Plugin API code against ${typings} and the figma-plugin-field-notes. Before you send a ` +
    "Plugin API script to figma_execute or any other Figma bridge, run atlas_check on it and fix every finding except " +
    "[deprecated-api]. Use atlas_lookup to confirm a name or signature, and atlas_search to find one.";
  const server = new McpServer({ name: "toko-atlas", version }, { capabilities: { tools: {} }, instructions });

  server.registerTool(
    "atlas_lookup",
    {
      description:
        `Look up Figma Plugin API names in ${typings}: signatures, docs, deprecations, which calls throw under ` +
        '`"documentAccess": "dynamic-page"`, field-notes entries on runtime gotchas, and links to Figma\'s guide pages. ' +
        "Use it before writing a Plugin API call you aren't sure of. Names can be written as code writes them: `figma.variables.getVariableByIdAsync`, " +
        "`TextNode.fontName`, `node.setBoundVariable`, `setRangeFontName`.",
      inputSchema: z.object({
        names: z.array(z.string().trim().min(1)).min(1).max(20).describe("1 to 20 API names, such as figma.loadFontAsync"),
      }),
      annotations,
    },
    async ({ names }) => toResult(lookupTool({ names })),
  );

  server.registerTool(
    "atlas_search",
    {
      description:
        'Find Figma Plugin API members for a task in plain words, such as "bind a variable to a fill color". Returns up ' +
        "to 5 candidates, with warnings from the field notes and links to Figma's guide pages. The ranking is rough, so confirm your pick with atlas_lookup " +
        "before using it.",
      inputSchema: z.object({
        question: z.string().trim().min(1).describe("What you want to do, in plain words"),
      }),
      annotations,
    },
    async ({ question }) => toResult(searchTool({ question })),
  );

  server.registerTool(
    "atlas_check",
    {
      description:
        "Check Figma Plugin API code before running it, such as a script for `figma_execute`. It finds syntax errors, " +
        `calls ${typings} doesn't have, calls that throw under \`"documentAccess": "dynamic-page"\`, and runtime ` +
        "gotchas from the field notes, such as frozen paints and mixed fonts. Pass `code`, or `path` to a plugin folder " +
        "or files (absolute paths). Every finding except `[deprecated-api]` can fail at runtime, so fix those before " +
        "running. A `[deprecated-api]` call still works, but has a replacement.",
      inputSchema: z.object({
        code: z.string().optional().describe("A script, as it would be sent to figma_execute. Give this or path."),
        path: z
          .union([z.string().min(1), z.array(z.string().min(1)).min(1)])
          .optional()
          .describe("A plugin folder, or JS/TS/HTML files, as absolute paths. Give this or code."),
        manifest: z.string().min(1).optional().describe("With path: the manifest.json to use instead of the folder's own"),
      }),
      annotations,
    },
    async (input) => toResult(checkTool(input)),
  );

  return server;
}

/** Serves until the client closes stdin. */
export function serve(): void {
  serveStdio(createServer);
}
