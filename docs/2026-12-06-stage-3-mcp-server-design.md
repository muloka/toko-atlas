# Stage 3: the MCP server, design

*Written 2026-12-06 for [#2](https://github.com/muloka/toko-atlas/issues/2). Louis decided the two big choices that day: ship all three tools now, with warnings on search results, and build on the official MCP SDK, version 2.*

## Why

Today, agents use toko-atlas only when an instruction tells them to run it from a shell, and only figma-console-mcp's CLAUDE.md does that. As an MCP server, its tools appear in the tool list of any client it's added to (Claude Code, Claude Desktop, Cursor, Gemini CLI), in any project. That reach is why the [vision](2026-12-05-vision.md) planned an MCP server from the start.

More use also matters for stage 2. Stage 2 improves `search` ranking, and it's planned from real questions in the opt-in usage log (`TOKO_ATLAS_LOG`). That log only fills when agents actually call the tools.

**Success:** an agent in any project, with toko-atlas added as an MCP server, looks up APIs, searches, and checks scripts before running them, without being told to in that project. The usage log shows those calls.

## Goals

- `npx -y toko-atlas mcp` starts an MCP server over stdio with three tools: `atlas_lookup`, `atlas_search` and `atlas_check`.
- Each tool gives the same answer as the matching command-line command: same functions, same text. The only addition is `atlas_check`'s closing line (below).
- Search results carry warnings, in both the MCP tool and the command-line `search`. This is part 2 of [#6](https://github.com/muloka/toko-atlas/issues/6).
- The usage log works from the MCP server, and records whether a call came from the command line or MCP.

## Non-goals

- **Search ranking.** That's stage 2, planned from the usage log (#6, part 3).
- **Severity on findings** ([#1](https://github.com/muloka/toko-atlas/issues/1)). It can be added to the tools' output later without breaking anything. Until then, `atlas_check`'s description says which findings must be fixed (below).
- **#3, #4 and #5:** the other `check` enhancements.
- **An HTTP transport, a hosted server, or authentication.** Local stdio only, which is how the vision describes it.
- **Any change to figma-console-mcp.** Atlas stays independent of it in both directions. Whether figma-console-mcp's CLAUDE.md later points agents at the MCP tools is that repo's call.

## Anti-goals

These would make it a failure even if it technically works:
- **Bloating the agent's context.** The vision limits it to three tools for this reason, and their descriptions stay short.
- **Printing anything to stdout** other than protocol messages. Over stdio, a stray line breaks the connection.
- **An incomplete check that looks clean.** The command-line tool exits 2 when a file was skipped or nothing was checked. The tool must say so just as plainly.
- **A slower command-line tool.** `lookup`, `search` and `check` must not load the SDK.

## Constraints

- **One npm package that runs two ways** (the vision). Node 22 or later.
- **TypeScript 7, test-first,** with tests run from `dist/` by `node --test`, as in stage 1.
- **Exact dependency pins,** as for MiniSearch: `@modelcontextprotocol/server` `2.4.0`, and `zod` at an exact 4.x version the SDK accepts (`^4.2.0`).
- **The usage log never records code or file paths.** That's the existing rule, and it stays.
- **jj for version control,** and a release as 0.5.0. Publishing needs a one-time code from Louis.

## Approaches

**How the server is built: decided, the official MCP SDK, version 2** (`@modelcontextprotocol/server` 2.4.0).
- **What it gives:** the SDK handles the protocol: version negotiation with each client, errors, and future spec changes. Inputs are declared as `zod` schemas, so bad input is rejected before our code runs. figma-console-mcp uses the same SDK, so Louis already knows it.
- **What it costs:** two runtime dependencies, the SDK (about 8 MB unpacked, with its core package) and `zod`. The command-line tool installs them too, a one-time download for `npx`.
- **Considered instead:** a hand-written server of about 150 to 200 lines with no dependencies. It was dropped because every protocol revision, and every client that behaves a little differently, would be ours to handle.
- **Ruled out:** SDK version 1, which pulls in Express, ajv and about 15 other packages, and which figma-console-mcp has moved off. Also a separate `toko-atlas-mcp` package, since the vision decided on one package.

**Search: decided, ship `atlas_search` now, with warnings on its results.**
- **Why:** stage 2 needs real search questions, and the log only gets them if agents can search.
- **Considered instead:** shipping only `atlas_lookup` and `atlas_check` until stage 2 improves ranking. That avoids unlabelled wrong answers but logs no search questions. With warnings, a trap that ranks first comes labelled.

## Design

### Running it

`mcp` is a new command of the existing `toko-atlas` program. It starts the server on stdio and runs until the client closes the connection. The command line loads the server code with a dynamic `import()` only for `mcp`, so the other commands never load the SDK.

How users add it:
- **Claude Code:** `claude mcp add toko-atlas -s user -- npx -y toko-atlas mcp`. `-s user` makes it available in every project.
- **Claude Desktop, Cursor and others:** `{ "command": "npx", "args": ["-y", "toko-atlas", "mcp"] }` in the client's MCP configuration.

The server reports its name as `toko-atlas`, and its version from `package.json`.

### Code layout

- **`src/format.ts`:** the text formatting, moved out of `src/cli.ts` (`formatFinding`, `formatLookup`, the note links), plus the new search formatting. The command line and the server print the same text.
- **`src/tools.ts`:** one plain function per tool, taking validated input and returning `{ text, isError? }`. They call `lookup`, `search` and `check`, format the result, and write the usage log. They don't use the SDK, so tests can call them directly.
- **`src/mcp.ts`:** builds the SDK server, registers the three tools with their descriptions and `zod` schemas, wraps each handler so a thrown error becomes an `isError` result, and connects the stdio transport.
- **`src/cli.ts`:** keeps argument parsing and exit codes, uses `src/format.ts`, and gains the `mcp` command.
- **`src/usage-log.ts`:** each entry gains `via: "cli"` or `via: "mcp"`.

### The tools

Each tool returns one text block, in the same format as the command line. No `structuredContent`: the text is what the agent reads, and sending the same data twice would cost context. The typings version in each description comes from the index, so it updates itself.

#### `atlas_lookup`

**Input:** `names`, a list of 1 to 20 strings. A list lets an agent look up several APIs in one call, as the command line already allows. (The vision wrote `query`; a list is my call, for that reason.)

**Output:** the same text as `toko-atlas lookup`, with results separated by blank lines. A name that isn't found isn't an error: the text says so, as the command line does. The command line's exit code 1 is for scripts, and has no equivalent here.

**Description (draft):**
> Look up Figma Plugin API names in @figma/plugin-typings 1.143.0: signatures, docs, deprecations, which calls throw under `"documentAccess": "dynamic-page"`, and field-notes entries on runtime gotchas. Use it before writing a Plugin API call you aren't sure of. Names can be written as code writes them: `figma.variables.getVariableByIdAsync`, `TextNode.fontName`, `node.setBoundVariable`, `setRangeFontName`.

#### `atlas_search`

**Input:** `question`, a non-empty string.

**Output:** up to 5 results, best first, as `Owner.member  summary`. Under each, an indented line for each warning that applies:
- **A field-notes rule is about this API:** from `API_MAP`, with the API its fix uses.
- **One overload throws under `dynamic-page`:** from the index's per-overload flag.
- **It needs `await figma.loadAllPagesAsync()` first under `dynamic-page`:** from the index.
- **Field notes:** each linked note entry's title and link.

The summary is the first line of the doc comment that isn't a "Note: …" boilerplate line or a tag line such as `@remarks` (17 members' docs have one right after the "Note:" line). If none is left, it's the first signature. This is #6, part 1, and it's my call to include it because it's the same function.

The command-line `search` prints the same. Its `--json` output gains `summary` and `warnings` on each hit, next to the existing `key` and `score`. An example from real 0.4.0 data, with the format to be polished in the plan:

```
SceneNodeMixin.setBoundVariable  Binds the provided `field` on this node to the given variable. …
  ! field-notes rule paint-bound-variable is about this API; its fix uses VariablesAPI.setBoundVariableForPaint
  ! one overload throws under dynamic-page (the variableId string form)
  - field notes: Paint variable bindings cannot use `node.setBoundVariable('fills', …)` …: <link>
VariablesAPI.setBoundVariableForPaint  Helper function to bind a variable to a SolidPaint.
  - field notes: Paint variable bindings …: <link>
```

For "get the main component of an instance", `InstanceNode.mainComponent` ranks first. It would now carry "field-notes rule sync-main-component-read is about this API; its fix uses InstanceNode.getMainComponentAsync".

**Description (draft):**
> Find Figma Plugin API members for a task in plain words, such as "bind a variable to a fill color". Returns up to 5 candidates, with warnings from the field notes. The ranking is rough, so confirm your pick with atlas_lookup before using it.

#### `atlas_check`

**Input:** exactly one of these:
- `code`: a script, as it would be sent to `figma_execute`;
- `path`: a string or a list of strings, each a plugin folder or a JS/TS/HTML file, with an optional `manifest`.

Giving both, neither, or `manifest` with `code` is an input error (`isError`). Relative paths resolve against the server's working directory, which the client sets, so the description asks for absolute paths. A path that doesn't exist is an input error.

**Output:** one line per finding, as `toko-atlas check` prints them, then a line for each skipped file. The ending depends on the result:
- **Findings, and the check was complete:** the finding lines and nothing more.
- **Clean and complete:** "No findings in N files." (or "in the script").
- **Incomplete**, when files were skipped or nothing was checked: a closing line that says the check is incomplete, and why, after any findings. An incomplete check is never presented as clean.

**The input schema is one flat object** with `code`, `path` and `manifest` all optional, and the "exactly one" rule is checked in the handler. A union at the top of the schema would become `anyOf`, and Claude's API rejects a tool whose input schema isn't a plain object at the top.

This differs from the command line on purpose. `toko-atlas check` prints nothing when clean, and writes skipped files to stderr, because a script reads its exit code. A tool result has no exit code, so the result's text has to say how the check went.

Findings are not an error: `isError` is only for input errors and unexpected failures.

**Description (draft):**
> Check Figma Plugin API code before running it, such as a script for `figma_execute`. It finds syntax errors, calls the typings don't have, calls that throw under `"documentAccess": "dynamic-page"`, and runtime gotchas from the field notes, such as frozen paints and mixed fonts. Pass `code`, or `path` to a plugin folder or files (absolute paths). Every finding except `[deprecated-api]` fails at runtime, so fix those before running. A `[deprecated-api]` call still works, but has a replacement.

Until #1 adds severity, that last sentence is the must-fix rule. It's accurate for every label today.

### Errors and robustness

- **A thrown error in a handler** becomes an `isError` result with the message. The server keeps running.
- **Nothing else writes to stdout.** The library code doesn't print, and the SDK's stdio transport owns stdout.
- **The index loads on the first call** and stays cached, as on the command line.

### The usage log

Entries are the same as the command line's, plus `via`. The variable has to reach the server's environment. Clients usually pass their own environment to the servers they start, and the README shows the `env` setting for clients that don't: `-e TOKO_ATLAS_LOG=…` for `claude mcp add`.

### Testing

- **Tool functions**, without the SDK: valid and invalid input, missing names, clean, findings, skipped files, and nothing checked.
- **Search formatting:** each warning type, the summary skipping "Note: …" lines, and the fallback to the signature.
- **One end-to-end test:** start `node dist/src/cli.js mcp` as a child process, and send newline-separated JSON-RPC messages over stdin: `initialize`, the `initialized` notification, `tools/list`, then `tools/call` for each tool. Check the three tool names and their input schemas, each result's text, and that stdout carries only JSON-RPC.
- **The command line:** update the `search` tests for the new warning lines, and check that `lookup`, `search` and `check` don't load the SDK.
- **One manual check with a real client** before release: add the local build to Claude Code (`claude mcp add toko-atlas-dev -- node <repo>/dist/src/cli.js mcp`, since the published 0.4.0 has no `mcp` command), and ask a session to check a script and to look up an API. It isn't automated.

### Release

- 0.5.0.
- **README:** a "Use it as an MCP server" section with the Claude Code, Claude Desktop and Cursor setups, the three tools, and the log setting. Update the status line.
- **Issues:** close #2. Check off parts 1 and 2 of #6, and leave #6 open for part 3.

## Left to the builder

- The exact `zod` schema code, and how the input errors are worded.
- The final wording of the descriptions, keeping them about as short as the drafts.
- Final details of the search warning format, and whether to cap the field-notes links per result.
- How the end-to-end test frames its messages, and its helper functions.
