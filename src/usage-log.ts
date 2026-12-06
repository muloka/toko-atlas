// An opt-in log of what was asked, for building search tests from real agent questions (stage 2).
// Set TOKO_ATLAS_LOG to a file path; each command appends one JSON line. Off by default.
// It never records a checked script's code or file paths, only finding ids and lines.
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export function logUsage(entries: Record<string, unknown>[], env: NodeJS.ProcessEnv = process.env): void {
  const file = env.TOKO_ATLAS_LOG;
  if (!file || !entries.length) return;
  const time = new Date().toISOString();
  try {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, entries.map((e) => JSON.stringify({ time, ...e }) + "\n").join(""));
  } catch {
    // A log that can't be written never changes a command's result.
  }
}
