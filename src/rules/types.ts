// The rule format of field-notes rules/lint-rules.json, schemaVersion 1 (rules/README.md).
import type { Role, Scan } from "../types.ts";

export type GuardKind =
  | "skipIfReceiverAssignedAbove"
  | "skipIfTextWithinLinesAbove"
  | "skipIfCaptureMatches"
  | "skipIfProjectMatches"
  | "skipIfObjectLiteralContains";

export type Guard =
  | {
      kind: "skipIfReceiverAssignedAbove";
      params: { receiverGroup: number; assignPattern: string; assignReceiverGroup: number; linesAbove: number };
    }
  | { kind: "skipIfTextWithinLinesAbove"; params: { text: string; linesAbove: number } }
  | { kind: "skipIfCaptureMatches"; params: { group: number; pattern: string } }
  | { kind: "skipIfProjectMatches"; params: { pattern: string; scan: Scan; role: RuleRole } }
  | { kind: "skipIfObjectLiteralContains"; params: { text: string } };

export type RuleRole = "worker" | "ui" | "any";

export interface RuleData {
  id: string;
  rule: string;
  pattern: string;
  flags: "multiline"[];
  scan: Scan;
  role: RuleRole;
  dynamicPageOnly: boolean;
  captures: Record<string, number>;
  guard: Guard | null;
  message: string;
  note: string;
  entry: string;
}

export type CompiledRule = RuleData & {
  /** The pattern, with `g`, plus `m` for "multiline". */
  regex: RegExp;
  /** The guard's assignPattern (with `g`) or pattern (without), when it has one. */
  guardRegex?: RegExp;
};

/** A JS/TS file of the project, as written, for skipIfProjectMatches. */
export interface ProjectFile {
  role: Role;
  text: string;
}

export interface RunContext {
  dynamicPage: boolean;
  projectFiles: ProjectFile[];
}
