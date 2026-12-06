// Loads and validates field-notes rules/lint-rules.json. Anything Atlas doesn't understand is an error,
// so a breaking field-notes release fails the build instead of linting wrongly.
import type { CompiledGuard, CompiledRule, RuleData, SingleGuard } from "./types.ts";

export class RuleFileError extends Error {
  override name = "RuleFileError";
}

const SCHEMA_VERSION = 1;
const SCANS = new Set(["raw", "noComments", "codeOnly"]);
const ROLES = new Set(["worker", "ui", "any"]);
const FLAGS = new Set(["multiline"]);

type ParamType = "string" | "int";
const GUARD_PARAMS: Record<SingleGuard["kind"], Record<string, ParamType>> = {
  skipIfReceiverAssignedAbove: { receiverGroup: "int", assignPattern: "string", assignReceiverGroup: "int", linesAbove: "int" },
  skipIfTextWithinLinesAbove: { text: "string", linesAbove: "int" },
  skipIfCaptureMatches: { group: "int", pattern: "string" },
  skipIfProjectMatches: { pattern: "string", scan: "string", role: "string" },
  skipIfObjectLiteralContains: { text: "string" },
};
// anyOf { guards } lists other guards, but not these.
const NOT_IN_ANY_OF = new Set(["anyOf", "skipIfProjectMatches"]);

const RULE_KEYS: Record<keyof RuleData, (v: unknown) => boolean> = {
  id: (v) => typeof v === "string",
  rule: (v) => typeof v === "string",
  pattern: (v) => typeof v === "string",
  flags: (v) => Array.isArray(v) && v.every((f) => FLAGS.has(f)),
  scan: (v) => typeof v === "string" && SCANS.has(v),
  role: (v) => typeof v === "string" && ROLES.has(v),
  dynamicPageOnly: (v) => typeof v === "boolean",
  captures: (v) => isObject(v) && Object.values(v).every(Number.isInteger),
  guard: (v) => v === null || isObject(v),
  message: (v) => typeof v === "string",
  note: (v) => typeof v === "string",
  entry: (v) => typeof v === "string",
};

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function compile(label: string, pattern: string, flags: string): RegExp {
  try {
    return new RegExp(pattern, flags);
  } catch (err) {
    throw new RuleFileError(`${label} doesn't compile: ${(err as Error).message}`);
  }
}

/** One guard as a list: [itself], or for anyOf, each guard it lists. */
function compileGuards(label: string, guard: unknown, inAnyOf = false): CompiledGuard[] {
  if (!isObject(guard)) throw new RuleFileError(`${label} guard must be { kind, params }`);
  const kind = guard.kind;
  if (typeof kind !== "string" || !(kind in GUARD_PARAMS || kind === "anyOf")) {
    throw new RuleFileError(`${label} uses guard kind ${JSON.stringify(kind)}, which Atlas doesn't implement`);
  }
  if (inAnyOf && NOT_IN_ANY_OF.has(kind)) throw new RuleFileError(`${label} guard anyOf can't list ${kind}`);
  const params = guard.params;
  if (Object.keys(guard).sort().join(",") !== "kind,params" || !isObject(params)) throw new RuleFileError(`${label} guard must be { kind, params }`);

  if (kind === "anyOf") {
    const guards = params.guards;
    if (Object.keys(params).join(",") !== "guards" || !Array.isArray(guards) || guards.length === 0) {
      throw new RuleFileError(`${label} guard anyOf params must be a non-empty guards list`);
    }
    return guards.flatMap((g, i) => compileGuards(`${label} anyOf[${i}]`, g, true));
  }

  const spec = GUARD_PARAMS[kind as SingleGuard["kind"]];
  const want = Object.keys(spec).sort().join(",");
  if (Object.keys(params).sort().join(",") !== want) throw new RuleFileError(`${label} guard ${kind} params must be ${want}`);
  for (const [name, type] of Object.entries(spec)) {
    const ok = type === "int" ? Number.isInteger(params[name]) : typeof params[name] === "string";
    if (!ok) throw new RuleFileError(`${label} guard param ${name} must be ${type === "int" ? "an integer" : "a string"}`);
  }
  if (kind === "skipIfProjectMatches" && (!SCANS.has(params.scan as string) || !ROLES.has(params.role as string))) {
    throw new RuleFileError(`${label} guard has an invalid scan or role`);
  }
  const compiled: CompiledGuard = { guard: guard as unknown as SingleGuard };
  if (kind === "skipIfReceiverAssignedAbove") {
    compiled.regex = compile(`${label} guard assignPattern`, params.assignPattern as string, "g");
  } else if (typeof params.pattern === "string") {
    compiled.regex = compile(`${label} guard pattern`, params.pattern, "");
  }
  return [compiled];
}

export function loadRules(json: unknown): CompiledRule[] {
  if (!isObject(json)) throw new RuleFileError("the rule file must be a JSON object");
  if (json.schemaVersion !== SCHEMA_VERSION) {
    throw new RuleFileError(`schemaVersion ${JSON.stringify(json.schemaVersion)} isn't supported; Atlas reads ${SCHEMA_VERSION}`);
  }
  if (!Array.isArray(json.rules)) throw new RuleFileError("rules must be a list");
  const seen = new Set<string>();
  return json.rules.map((raw, idx) => {
    if (!isObject(raw)) throw new RuleFileError(`rules[${idx}] must be an object`);
    const label = typeof raw.id === "string" ? `rule ${raw.id}` : `rules[${idx}]`;
    const keys = Object.keys(RULE_KEYS) as (keyof RuleData)[];
    const missing = keys.filter((k) => !(k in raw));
    const unexpected = Object.keys(raw).filter((k) => !(k in RULE_KEYS));
    if (missing.length) throw new RuleFileError(`${label} is missing ${missing.join(", ")}`);
    if (unexpected.length) throw new RuleFileError(`${label} has unexpected keys ${unexpected.join(", ")}`);
    for (const k of keys) {
      if (!RULE_KEYS[k](raw[k])) throw new RuleFileError(`${label} has an invalid ${k}: ${JSON.stringify(raw[k])}`);
    }
    const data = raw as unknown as RuleData;
    if (seen.has(data.id)) throw new RuleFileError(`${label} is duplicated`);
    seen.add(data.id);

    const regex = compile(`${label} pattern`, data.pattern, "g" + (data.flags.includes("multiline") ? "m" : ""));
    return { ...data, regex, guards: raw.guard === null ? [] : compileGuards(label, raw.guard) };
  });
}
