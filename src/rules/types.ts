// The rule format of field-notes rules/lint-rules.json, schemaVersion 1 (rules/README.md, v5.11.0).
import type { Role, Scan } from "../types.ts";

/** A guard other than anyOf. */
export type SingleGuard =
  | {
      kind: "skipIfReceiverAssignedAbove";
      params: { receiverGroup: number; assignPattern: string; assignReceiverGroup: number; linesAbove: number };
    }
  | { kind: "skipIfTextWithinLinesAbove"; params: { text: string; linesAbove: number } }
  | { kind: "skipIfCaptureMatches"; params: { group: number; pattern: string } }
  | { kind: "skipIfProjectMatches"; params: { pattern: string; scan: Scan; role: RuleRole } }
  | { kind: "skipIfObjectLiteralContains"; params: { text: string } };

/** anyOf skips a match when any guard it lists would. It can't list anyOf or skipIfProjectMatches. */
export type Guard = SingleGuard | { kind: "anyOf"; params: { guards: SingleGuard[] } };

export type GuardKind = Guard["kind"];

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

export interface CompiledGuard {
  guard: SingleGuard;
  /** Its assignPattern (with `g`) or pattern (without), when it has one. */
  regex?: RegExp;
}

export type CompiledRule = RuleData & {
  /** The pattern, with `g`, plus `m` for "multiline". */
  regex: RegExp;
  /** The guard as a list: none, the one guard, or what an anyOf lists. A match is skipped when any of them would. */
  guards: CompiledGuard[];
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
