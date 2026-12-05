# Spike 00: index and search prototype

Indexes `@figma/plugin-typings` with ts-morph, looks up API members, and scores MiniSearch against 14 plain-language questions. This is a prototype, not the package. The design and results are in [`docs/2026-12-05-vision.md`](../../docs/2026-12-05-vision.md).

Written on 2026-12-05 during work on figma-console-mcp, in a temporary folder. Copied here unchanged so it can't be lost, and rerun the same day: the index came out byte-identical.

## Run

```bash
npm install                 # ts-morph 28.0.0, minisearch 7.2.0, @figma/plugin-typings 1.143.0 (pinned)
npm run build-index         # writes plugin-api-index.json (gitignored) and prints its stats
npm run search-eval         # 14 questions: rank of the right answer, then totals
npm run lookup -- figma.variables.setBoundVariableForPaint InstanceNode.mainComponent node.setBoundVariable
```

The scripts take their dependency folder as an argument because they were written to run against a separate `node_modules`. The npm scripts pass this folder.

## Files

| File | What it does |
|---|---|
| `build-index.mjs` | `<deps-dir> <plugin-api.d.ts> <out.json>`: one entry per declaration (`Owner.member`) with each overload's signature, doc and deprecation, plus every interface's flattened members, inherited ones included |
| `lookup.mjs` | `<index.json> <query...>`: resolves `figma.a.b`, `Type.member`, `Type`, `someVar.member` and bare member names |
| `search-eval.mjs` | `<deps-dir> <index.json>`: MiniSearch over the declarations, compared with substring matching |
| `related/index-typings.cjs` | An earlier version using only the TypeScript compiler API. It lists each interface's own members, not inherited ones; the ts-morph version adds those |
| `related/guard-scan.mjs` | A scan of figma-console-mcp's own code for `dynamic-page` violations, written alongside 0.6.8's guard test, with rules copied from field-notes' `lint_plugin.py`. Kept for the shared-rule-list question |
