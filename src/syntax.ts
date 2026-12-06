// A script on stdin, compiled the way figma_execute runs it, to catch one that can't run at all.
// Atlas's other checks match patterns and never parse, so without this a broken script passes clean.
import { Script } from "node:vm";
import type { Finding } from "./types.ts";

// figma-console-mcp's bridge evaluates "(async function() {\n" + code + "\n})()" (figma-desktop-bridge/code.js),
// so top-level await and return are fine. The wrapper adds one line above the script.
const OPEN = "(async function() {\n";
const CLOSE = "\n})";
const FILENAME = "<toko-atlas-syntax>";
// JavaScript's line terminators: \r\n, \n, \r, and the line and paragraph separators U+2028 and U+2029.
const LINE_BREAK = new RegExp(`\r\n|[\n\r${String.fromCharCode(0x2028, 0x2029)}]`);

/** A syntax-error finding if the script doesn't compile, else null. It compiles the script; it never runs it. */
export function syntaxFinding(code: string, path = "<code>"): Finding | null {
  try {
    new Script(OPEN + code + CLOSE, { filename: FILENAME });
    return null;
  } catch (err) {
    if ((err as Error).name !== "SyntaxError") throw err;
    const lines = code.split(LINE_BREAK).length;
    const at = new RegExp(`^${FILENAME}:(\\d+)`).exec((err as Error).stack ?? "");
    const line = at ? Number(at[1]) - 1 : lines;
    // Past the script's end, the error is about the wrapper's closing brace: the script left something open.
    const pastEnd = line > lines;
    const why = pastEnd ? "it ends before every bracket, string or comment is closed" : (err as Error).message;
    return {
      id: "syntax-error",
      rule: "syntax-error",
      source: "syntax",
      path,
      line: pastEnd ? lines : Math.max(1, line),
      message: `The script doesn't parse as JavaScript (${why}), so figma_execute would fail before running any of it.`,
    };
  }
}
