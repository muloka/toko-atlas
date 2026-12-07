// A port of strip_js_comments in field-notes v5.10.0 scripts/lint_plugin.py (unchanged since v5.1.1), line for line.
// Like Python, it walks the code by code point.
import type { Scan } from "./types.ts";

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return",
  "case",
  "throw",
  "in",
  "of",
  "typeof",
  "void",
  "delete",
  "new",
  "else",
  "do",
  "yield",
  "await",
]);
const REGEX_PRECEDING_CHARS = new Set("([{,;:?=!&|^~+-*%<>");

// Python's str.isalnum() and str.isspace().
const ALNUM = /^[\p{L}\p{N}]$/u;
const SPACE = /^\s$/;

function canStartRegex(prevSigChar: string, prevWord: string): boolean {
  if (prevSigChar === "") return true;
  if (REGEX_PRECEDING_CHARS.has(prevSigChar)) return true;
  if (REGEX_PRECEDING_KEYWORDS.has(prevWord)) return true;
  return false;
}

type State = "code" | "line_comment" | "block_comment" | "regex" | "string";

/** Replaces comments (and, with blankStrings, string and regex contents) with spaces, keeping every newline. */
export function stripJsComments(code: string, opts: { blankStrings?: boolean } = {}): string {
  const blankStrings = opts.blankStrings ?? false;
  const cps = Array.from(code);
  const out: string[] = [];
  let i = 0;
  const n = cps.length;
  let state: State = "code";
  let quote = "";
  let inRegexClass = false;
  let prevSigChar = "";
  let prevWord = "";
  const curWord: string[] = [];

  const flushWord = () => {
    if (curWord.length) {
      prevWord = curWord.join("");
      curWord.length = 0;
    }
  };

  while (i < n) {
    const ch = cps[i]!;
    const nxt = i + 1 < n ? cps[i + 1]! : "";
    if (state === "code") {
      if (ch === "/" && nxt === "/") {
        flushWord();
        state = "line_comment";
        out.push("  ");
        i += 2;
        continue;
      }
      if (ch === "/" && nxt === "*") {
        flushWord();
        state = "block_comment";
        out.push("  ");
        i += 2;
        continue;
      }
      if (ch === "/" && nxt !== "/" && nxt !== "*" && canStartRegex(prevSigChar, prevWord)) {
        flushWord();
        state = "regex";
        inRegexClass = false;
        out.push("/");
        prevSigChar = "/";
        prevWord = "";
        i += 1;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        flushWord();
        state = "string";
        quote = ch;
        out.push(ch);
        prevSigChar = ch;
        prevWord = "";
        i += 1;
        continue;
      }
      if (ALNUM.test(ch) || ch === "_" || ch === "$") {
        curWord.push(ch);
        prevSigChar = ch;
      } else {
        if (curWord.length) flushWord();
        if (!SPACE.test(ch)) {
          prevSigChar = ch;
          prevWord = "";
        }
      }
      out.push(ch);
      i += 1;
    } else if (state === "line_comment") {
      if (ch === "\n") {
        state = "code";
        out.push("\n");
      } else {
        out.push(" ");
      }
      i += 1;
    } else if (state === "block_comment") {
      if (ch === "*" && nxt === "/") {
        state = "code";
        out.push("  ");
        i += 2;
      } else if (ch === "\n") {
        out.push("\n");
        i += 1;
      } else {
        out.push(" ");
        i += 1;
      }
    } else if (state === "regex") {
      if (ch === "\\" && i + 1 < n) {
        if (blankStrings) out.push(cps[i + 1] === "\n" ? "\n" : "  ");
        else out.push(ch, cps[i + 1]!);
        i += 2;
        continue;
      }
      if (ch === "\n") {
        state = "code";
        out.push("\n");
        i += 1;
        continue;
      }
      if (ch === "[" && !inRegexClass) {
        inRegexClass = true;
        out.push(blankStrings ? " " : ch);
        i += 1;
        continue;
      }
      if (ch === "]" && inRegexClass) {
        inRegexClass = false;
        out.push(blankStrings ? " " : ch);
        i += 1;
        continue;
      }
      if (ch === "/" && !inRegexClass) {
        state = "code";
        prevSigChar = "/";
        out.push("/");
        i += 1;
        continue;
      }
      out.push(blankStrings ? " " : ch);
      i += 1;
    } else {
      // string
      if (ch === "\\" && i + 1 < n) {
        if (blankStrings) out.push(cps[i + 1] === "\n" ? "\n" : "  ");
        else out.push(ch, cps[i + 1]!);
        i += 2;
        continue;
      }
      if (ch === quote) {
        state = "code";
        prevSigChar = quote;
        out.push(ch);
      } else if (ch === "\n" && quote !== "`") {
        // A raw newline can't sit inside a '...' or "..." string, so whatever opened this
        // "string" (e.g. the apostrophe in JSX text like <p>Don't</p>) ends at the line.
        state = "code";
        out.push("\n");
      } else if (blankStrings) {
        out.push(ch === "\n" ? "\n" : " ");
      } else {
        out.push(ch);
      }
      i += 1;
    }
  }
  return out.join("");
}

/** The text a rule with this scan runs on. */
export function scanText(code: string, scan: Scan): string {
  if (scan === "raw") return code;
  if (scan === "noComments") return stripJsComments(code);
  return stripJsComments(code, { blankStrings: true });
}
