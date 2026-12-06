# Toko Atlas

> Toko Atlas works on its own: it doesn't need figma-console-mcp or its Toko Relay plugin, whatever the shared name suggests.

A lookup and script-check tool for agents that write Figma Plugin API code. It combines what [`@figma/plugin-typings`](https://www.npmjs.com/package/@figma/plugin-typings) says the API offers with what the field notes found actually breaks at runtime. The plan is one npm package that runs as a command-line tool and as an MCP server, next to any Figma tool that runs Plugin API code.

**Status:** stage 1, a command-line tool on npm. The MCP server is stage 3.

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
| `lookup <name>...` | What the typings say about `figma.a.b`, `Type.member`, `Type` or a member name, with linked field-notes entries | 1 if a name isn't in the typings |
| `search <question...>` | The 5 API members that best match a plain-language question, deprecated ones left out | 0 |
| `check [path...]` | field-notes' lint rules, plus Atlas's own checks (below). With no path or `-`, checks a script read from stdin | 1 if it finds anything, 2 if it couldn't check everything |

All three take `--json`. `check` also takes `--manifest <file>`, for paths only. Every command exits 2 on a usage error or a path that doesn't exist. `check` also exits 2 when it couldn't check a file, such as one it can't read or a named file that isn't JS/TS or HTML (it lists them on stderr), or when it found no JS/TS or HTML files at all. An incomplete check isn't a clean one. `lookup` accepts names as code writes them, such as `figma.loadFontAsync()` or `selection[0].fills`.

`check` labels each finding with its rule, such as `[dynamic-page-sync-api]` from field-notes. Atlas's own checks use these labels:

- `[syntax-error]`: a script on stdin doesn't parse as JavaScript. Atlas compiles it the way `figma_execute` runs it, inside an async function, so top-level `await` and `return` are fine. It never runs the script. Files in a folder aren't compiled, since they may be modules, TypeScript or bundles.
- `[unknown-api]`: the typings don't have it, such as `figma.variables.getVariableByName`.
- `[throws-under-dynamic-page]`: deprecated, and the typings say it will throw when the manifest has `"documentAccess": "dynamic-page"`, such as `figma.variables.getVariableById`. With no manifest, as for a script on stdin, `check` assumes `dynamic-page`, like field-notes' linter. `lookup` marks these members, and single overloads like the string-ID form of `createVariable`, with "throws under dynamic-page".
- `[needs-load-all-pages]`: in a plugin folder whose manifest has `dynamic-page`, a call to `figma.root.findAll`, `findOne`, `findAllWithCriteria` or `findWidgetNodesByWidgetId` when no worker file calls `figma.loadAllPagesAsync()`. The typings say these need it first. A script on stdin doesn't get this one: the plugin that runs it decides whether pages are loaded, and figma-console-mcp's bridge loads them when it starts.
- `[deprecated-api]`: any other deprecated call, such as `figma.getSlideGrid`. It still works, but has a replacement.

- [Vision and prototype results](docs/2026-12-05-vision.md)
- [Spike 00: index and search prototype](spikes/00-index-prototype/)
- [Spec: files and roles](spec/files-and-roles.md), meaning which code `atlas_check` checks and as what

### Logging what agents ask (optional)

Set `TOKO_ATLAS_LOG` to a file path, and each command appends one JSON line to it: the `search` question and its results, each `lookup` name and what it resolved to, and `check`'s finding ids and lines. It never records a checked script's code or file paths. It's off by default, and a log that can't be written never changes a command's result. Real questions from this log become stage 2's search tests.

```bash
export TOKO_ATLAS_LOG="$HOME/.toko-atlas/usage.jsonl"
```

