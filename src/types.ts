/** Which text a rule's pattern runs on: the code as written, without comments, or without comments, strings and regex bodies. */
export type Scan = "raw" | "noComments" | "codeOnly";

/** Where code runs: the plugin's main thread, its UI iframe, or unknown (both rule sets apply). */
export type Role = "worker" | "ui" | "both";

/** One piece of code to run rules on: a code file, or one inline <script> of a page. */
export interface Chunk {
  path: string;
  role: Role;
  /** The line of the file where `text` starts. */
  firstLine: number;
  text: string;
}

export interface Finding {
  id: string;
  rule: string;
  path: string;
  line: number;
  message: string;
  source: "field-notes" | "typings" | "syntax";
  /** The field-notes note file, such as notes/dynamic-page-and-events.md. */
  note?: string;
  /** The GitHub anchor of the note's ### entry. */
  entry?: string;
  /** For typings findings, the declaration key, such as PluginAPI.getNodeById. */
  api?: string;
}

/** What to check: a code string, or files and folders (spec/files-and-roles.md). */
export type CheckInput =
  | { kind: "code"; code: string }
  | {
      kind: "paths";
      paths: string[];
      /** A manifest.json to use instead of the folder's own. */
      manifest?: string;
      /** Where relative paths start, and what paths in findings are relative to unless the input is one folder. Default: process.cwd(). */
      cwd?: string;
    };

/** A file that couldn't be checked, and why. */
export interface Skipped {
  path: string;
  reason: string;
}
