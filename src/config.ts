import { readFileSync } from "node:fs";
import { join } from "node:path";
import { packageRoot } from "./paths.ts";

export interface AtlasConfig {
  fieldNotes: { repo: string; tag: string; commit: string };
}

/** Reads atlas.config.json, which pins the field-notes release. */
export function readConfig(): AtlasConfig {
  const file = join(packageRoot(), "atlas.config.json");
  const json: unknown = JSON.parse(readFileSync(file, "utf8"));
  const fieldNotes = (json as { fieldNotes?: Record<string, unknown> } | null)?.fieldNotes;
  const repo = fieldNotes?.repo;
  const tag = fieldNotes?.tag;
  const commit = fieldNotes?.commit;
  if (typeof repo !== "string" || typeof tag !== "string" || typeof commit !== "string" || !/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error(`${file}: fieldNotes needs a repo, a tag and a 40-character commit SHA`);
  }
  return { fieldNotes: { repo, tag, commit } };
}

/** Throws unless the checked-out commit is the pinned one. */
export function assertPinnedCommit(headSha: string, pin: AtlasConfig["fieldNotes"]): void {
  if (headSha.trim() !== pin.commit) {
    throw new Error(
      `field-notes ${pin.tag} resolved to ${headSha.trim()}, but atlas.config.json pins ${pin.commit}. ` +
        `If the tag moved on purpose, update the pin.`,
    );
  }
}
