# Files and roles

How `atlas_check` decides **which code to check and as what**: the manifest, which files, each file's role, and how files become chunks. Once it has chunks, it runs field-notes' rules on them as field-notes' [`rules/README.md`](https://github.com/muloka/figma-plugin-field-notes/blob/v5.1.1/rules/README.md) specifies, at the pinned release.

This spec belongs to Atlas. It was decided on 2026-12-05 that it lives here, not in field-notes, because it's about how a linter walks a project, not about Figma's runtime. It follows `lint_plugin.py` at field-notes `v5.1.1`, so the two linters find the same things, with one deliberate difference: role markers are matched as [whole words](#whole-word-markers). The text started from a draft written for field-notes.

## Inputs

| Input | Treated as |
|---|---|
| A code string (`code`, or stdin for the command-line tool) | One code file with no manifest, plus the [string exceptions](#code-strings) below |
| One or more file paths | Those files, with no manifest unless `--manifest` is given |
| One folder path | Every file under it, and its `manifest.json` if it has one |

## The manifest

- With `--manifest <file>`, that file. Otherwise, when the only path given is a folder containing `manifest.json`, that file. Otherwise there is none.
- `dynamic-page` is on when the manifest's `documentAccess` is `"dynamic-page"`. A manifest that can't be parsed, or isn't a JSON object, counts as one without `documentAccess`, so it's **off**. With no manifest at all, it's **on**.
- The manifest names files relative to its own folder: `main` (a string) and `ui` (a string, or an object whose string values are file names). A named file that doesn't exist is ignored.

## Which files

- Code files (`.js`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.jsx`) and pages (`.html`, `.htm`). Any other file is ignored, even one the manifest names.
- Every such file under a given folder, except under a folder named `.git`, `node_modules`, `.venv`, `venv`, `__pycache__`, `.next`, `.turbo`, `dist` or `build`. That's judged on the path as walked from the given folder, not on where a symlink points.
- Plus the manifest's `main` and `ui` files, even when they're outside the given paths. This applies only when a manifest is in play.
- A file is identified by its real path, with symlinks resolved, so a file reached twice is linted once. (A symlink pointing outside the folder must not crash the walk. `lint_plugin.py` fixed that in `v5.1.1`.)

## Roles

The first match wins:

1. A page, or a file the manifest's `ui` names: `ui`.
2. The manifest's `main`: `worker`. This beats the file extension, so a `main` of `code.tsx` is `worker`.
3. A `.tsx` or `.jsx` file: `ui`.
4. Otherwise, the file's `codeOnly` text decides, so comments and strings don't count:
   - `figma.` and none of `parent.postMessage`, `document.` or `window.`: `worker`;
   - one of those and no `figma.`: `ui`;
   - both, or neither: `both`, which gets the worker and the UI rules.

### Whole-word markers

A marker (`figma.`, `parent.postMessage`, `document.`, `window.`) counts only when the character before it isn't an identifier character (`A`–`Z`, `a`–`z`, `0`–`9`, `_`, `$`). As a regular expression, it's `(?<![A-Za-z0-9_$])window\.`, and the same for the others.

| Text | Counts as `window.`? |
|---|---|
| `window.focus()` | Yes |
| `globalThis.window.focus()` | Yes: a `.` before it is fine |
| `subwindow.focus()` | No |
| `$window.focus()` | No |

`lint_plugin.py` uses plain substring tests, so on files like the last two its roles differ from Atlas's. Whole words were chosen on 2026-12-05 ([question 7](../docs/2026-12-05-vision.md#7-whole-word-role-markers-decided)), because a name that merely ends in a marker shouldn't change a file's role and turn off the rules that apply to it.

## Chunks

- A code file is one chunk, starting at line 1.
- A page contributes each inline `<script>` without a `src` attribute, whatever its `type`, always with role `ui`. Its chunk starts on the line where the opening tag ends.
- Paths in findings use `/` separators and are relative to the folder given. A file outside that folder is reported by its absolute path. When the input isn't a single folder, paths are relative to the current directory.

## Code strings

A code string is checked as one code file with no manifest, with these exceptions:
- **The import scanner doesn't run.** Figma's loader only reads plugin files, and a string sent to `figma_execute` is evaluated, never loaded.
- **The string is the whole project** for `skipIfProjectMatches`.
- Its role comes from its content, as for a file. A `figma_execute` script that uses `figma.` and no DOM comes out as `worker`.

## Fixtures

[`fixtures/`](fixtures/) holds Atlas's own cases for this spec, in field-notes' fixture format: a small plugin plus an `expected.json` with the exact `findings` and the `negativeFor` rules that must not fire.

| Case | Covers |
|---|---|
| `role-detection` | Object-form manifest `ui`, `.htm`, `.jsx`, DOM-only, both, neither, `figma.` only in comments and strings, and skipped `node_modules/` and `dist/` |
| `manifest-main-tsx` | The manifest's `main` beating the `.tsx` extension |
| `manifest-unreadable` | An unparseable manifest turning `dynamic-page` off |
| `role-whole-word-markers` | Whole-word markers: `subwindow.` and `$document.` don't count, `globalThis.window.` does |

They come from a draft field-notes branch, `role-spec` (commit `ae241b7`, not published), copied on 2026-12-05.
- **The first three are unchanged** and match `lint_plugin.py` at `v5.1.1`.
- **`role-whole-word-markers` started as `role-substring-match`.** It's been renamed and extended with `dollar.js` and `dotted.js`, and its `expected.json` now expects whole-word behavior. It was checked against a copy of `lint_plugin.py` `v5.1.1` patched to use whole-word markers. The unpatched linter differs on it by design, with 0 findings instead of 2.

Atlas also runs field-notes' shared fixtures (`rules/fixtures/`) from the pinned release. Those cover the rules; these cover files and roles.

**Not covered yet:**
- a symlink pointing outside the folder (field-notes covers it with a unit test, not a fixture);
- code-string input, which has no fixture format yet.
