# Toko Atlas

> Toko Atlas works on its own: it doesn't need figma-console-mcp or its Toko Relay plugin, whatever the shared name suggests.

A lookup and script-check tool for agents that write Figma Plugin API code. It combines what [`@figma/plugin-typings`](https://www.npmjs.com/package/@figma/plugin-typings) says the API offers with what the field notes found actually breaks at runtime. It's one npm package that runs as a command-line tool and as an MCP server, next to any Figma tool that runs Plugin API code.

**Status:** a command-line tool and an MCP server, on npm. Since 0.9.0 (stage 2), `search` also finds field-notes entries and types, tested on real agent questions.

## Use

Node 22 or later.

```bash
npm install -g toko-atlas     # or run it without installing: npx toko-atlas <command>
```

```bash
toko-atlas lookup figma.variables.setBoundVariableForPaint InstanceNode.mainComponent
toko-atlas search bind a variable to a fill
toko-atlas check path/to/plugin          # a plugin folder, or files
echo 'figma.getNodeById("1:2")' | toko-atlas check    # a script on stdin, as sent to figma_execute
```

From a clone, `npm install && npm run build && npm link` does the same. The build clones field-notes at its pinned release, so it needs `git` and network access.

| Command | Does | Exit code |
|---|---|---|
| `lookup <name>...` | What the typings say about `figma.a.b`, `Type.member`, `Type` or a member name, with linked field-notes entries and Figma guide pages | 1 if a name isn't in the typings |
| `search <question...>` | Up to 7 results for a plain-language question, best first: the 5 best API members or types and up to 2 field-notes entries, deprecated ones left out. Members and types come with a summary and any warnings (below) | 0 |
| `check [path...]` | field-notes' lint rules, plus Atlas's own checks (below). With no path or `-`, checks a script read from stdin | 1 if it finds anything, 2 if it couldn't check everything |

All three take `--json`. `check` also takes `--manifest <file>`, for paths only. Every command exits 2 on a usage error or a path that doesn't exist. `check` also exits 2 when it couldn't check a file, such as one it can't read or a named file that isn't JS/TS or HTML (it lists them on stderr), when it found no JS/TS or HTML files at all, or when the script on stdin is empty or only whitespace. An incomplete check isn't a clean one. `lookup` accepts names as code writes them, such as `figma.loadFontAsync()` or `selection[0].fills`.

`check` labels each finding with its rule, such as `[dynamic-page-sync-api]` from field-notes. Atlas's own checks use these labels:

- `[syntax-error]`: a script on stdin doesn't parse as JavaScript. Atlas compiles it the way `figma_execute` runs it, inside an async function, so top-level `await` and `return` are fine. It never runs the script. Files in a folder aren't compiled, since they may be modules, TypeScript or bundles.
- `[unknown-api]`: the typings don't have it, such as `figma.variables.getVariableByName`.
- `[throws-under-dynamic-page]`: deprecated, and the typings say it will throw when the manifest has `"documentAccess": "dynamic-page"`, such as `figma.variables.getVariableById`. With no manifest, as for a script on stdin, `check` assumes `dynamic-page`, like field-notes' linter. `lookup` marks these members, and single overloads like the string-ID form of `createVariable`, with "throws under dynamic-page".
- `[needs-load-all-pages]`: under `dynamic-page`, a call to `figma.root.findAll`, `findOne`, `findAllWithCriteria` or `findWidgetNodesByWidgetId` when no worker file calls `figma.loadAllPagesAsync()`, or for a script on stdin, when the script doesn't. The typings say these need it first, and the plugin that runs a script may not load pages, or may not have finished. One `await figma.loadAllPagesAsync()` at the top of a script also clears field-notes' `[dynamic-page-unloaded-walk]` and `[documentchange-without-loadall]`.
- `[deprecated-api]`: any other deprecated call, such as `figma.getSlideGrid`. It still works, but has a replacement.

A script on stdin skips one field-notes rule, `[import-loader-regex]`. Figma scans a plugin's own files for `import(` when it loads them, even in comments and strings, but not code that a running plugin passes to `eval`, as `figma_execute` does. So check a saved bridge script on stdin (`toko-atlas check < script.js`), not by path, or text it embeds can give a false alarm. This was tested with `import(` in strings, comments and JSON; whether a real `import()` call works in such a script wasn't.

`search` answers with API members, types and field-notes entries in one list, best first. A code name in the question that `lookup` resolves to one member or type, such as `figma.on` or `RGBA`, comes first among the API results, or its replacement when it's deprecated; with `--json` it has `named: true` and keeps its own score, so the scores aren't always in descending order. An entry is one line, `field notes:` and its title and link, so a question about a runtime behaviour, such as `hot reload`, can open with the entry that explains it. A type prints like a member: its name, a summary, and its linked entries. `search` puts warnings under a member when the field notes or the typings know a trap: a field-notes rule about that API and the API its fix uses, an overload that throws under `dynamic-page`, or a call that needs `figma.loadAllPagesAsync()` first. Linked field-notes entries follow, each printed once per answer, and not at all when the entry is itself a result. Then links to Figma's guide pages on developers.figma.com, from the typings and from a table Atlas keeps (`src/guide-map.ts`), also once per answer. With `--json`, every result has a `kind`: a `member` or `type` has `summary`, `warnings`, `notes` and `guides` (a type's warnings and guides are empty), and an `entry` has `key`, `kind`, `score`, `title` and `url`. The ranking is rough, so confirm a pick with `lookup`.

```
$ toko-atlas search bind a variable to a fill color
field notes: Paint variable bindings cannot use node.setBoundVariable('fills', variable): https://github.com/…
field notes: Binding a stroke or fill again to the same variable keeps the colour passed in: https://github.com/…
VariableBindableColorStopField  'color'
SceneNodeMixin.setBoundVariable  Binds the provided `field` on this node to the given variable. …
  ! field-notes rule paint-bound-variable is about this API; its fix uses VariablesAPI.setBoundVariableForPaint
  …
  ! an overload throws under dynamic-page: setBoundVariable( field: …, variableId: string | null, ): void
  - field notes: Passing an id instead of the variable or collection throws under documentAccess: "dynamic-page": https://github.com/…
  …
  - guide: https://developers.figma.com/docs/plugins/working-with-variables
…
VariablesAPI.setBoundVariableForPaint  Helper function to bind a variable to a {@link SolidPaint}.
…
```

Each field-notes entry has an APIs line that lists the members and types it's about, and Atlas links the entry to those. Nothing is hidden from a node type that has the same member: the entry shows there too, labelled with the type it's about. `lookup FrameNode.remove` shows `(about ComponentNode, ComponentSetNode) A deleted component still resolves by id, …`, and an entry about `RectangleNode.clone` shows on every node type's `clone`, labelled `(about RectangleNode)`. `lookup` shows a type's entries too, such as `VariableComposedColor`'s. An entry without an APIs line falls back to the members its code spans name.

- [Vision and prototype results](docs/2026-12-05-vision.md)
- [Spike 00: index and search prototype](spikes/00-index-prototype/)
- [Spec: files and roles](spec/files-and-roles.md), meaning which code `atlas_check` checks and as what

## Use it as an MCP server

`toko-atlas mcp` offers the same three commands as MCP tools over stdio, so an agent in any project can call them. To add it to Claude Code for every project:

```bash
claude mcp add toko-atlas -s user -- npx -y toko-atlas mcp
```

For Claude Desktop, Cursor and other clients, add it to the client's MCP configuration:

```json
{ "mcpServers": { "toko-atlas": { "command": "npx", "args": ["-y", "toko-atlas", "mcp"] } } }
```

- `atlas_lookup`: `names`, 1 to 20 API names. Answers as `lookup` does.
- `atlas_search`: `question`, in plain words. Answers as `search` does: members, types and field-notes entries, warnings included.
- `atlas_check`: `code`, a script as sent to `figma_execute`, or `path`, a plugin folder or files, with an optional `manifest`. Use absolute paths: relative ones start from the server's working directory. It gives the same findings as `check`, then a closing line, since a tool result has no exit code: "No findings in …" when clean, or that the check is incomplete and why.

The server also sends instructions, which many clients show the agent when a session starts: run `atlas_check` on a script before sending it to `figma_execute` or another Figma bridge. The tools only read. Input a tool can't use comes back as an error result; findings never do.

## Logging what agents ask (optional)

Set `TOKO_ATLAS_LOG` to a file path, and each command or tool call appends one JSON line to it: the `search` question and its results, each `lookup` name and what it resolved to, and `check`'s finding ids and lines. It never records a checked script's code or file paths. Each line's `via` says whether it came from the command line or the MCP server, and an MCP line's `client` is the name and version the MCP client gave, if it gave them, so you can tell agents that share a log apart. It's off by default, and a log that can't be written never changes a command's result. Real questions from this log are among `search`'s tests, in `test/data/search-questions.json`.

```bash
export TOKO_ATLAS_LOG="$HOME/.toko-atlas/usage.jsonl"
```

An MCP client started from your shell usually passes this on to the servers it starts. For one that doesn't, such as a desktop app, set it in the server's configuration: `claude mcp add toko-atlas -s user -e TOKO_ATLAS_LOG="$HOME/.toko-atlas/usage.jsonl" -- npx -y toko-atlas mcp`, or `"env": { "TOKO_ATLAS_LOG": "/Users/you/.toko-atlas/usage.jsonl" }` next to `"command"` in the JSON.

