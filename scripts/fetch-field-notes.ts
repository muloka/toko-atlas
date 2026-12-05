// Checks out field-notes at the pinned tag, verifies the commit, and copies the rule file into data/.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { assertPinnedCommit, readConfig } from "../src/config.ts";
import { dataPath, vendorPath } from "../src/paths.ts";
import { loadRules } from "../src/rules/load.ts";

const { fieldNotes } = readConfig();
const dest = vendorPath("field-notes");

function headOf(dir: string): string | null {
  try {
    return execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

if (existsSync(dest) && headOf(dest) === fieldNotes.commit) {
  console.log(`field-notes ${fieldNotes.tag} already at ${fieldNotes.commit}`);
} else {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dirname(dest), { recursive: true });
  execFileSync(
    "git",
    ["-c", "advice.detachedHead=false", "clone", "--quiet", "--depth", "1", "--branch", fieldNotes.tag, fieldNotes.repo, dest],
    { stdio: "inherit" },
  );
  assertPinnedCommit(headOf(dest) ?? "(no commit)", fieldNotes);
  console.log(`field-notes ${fieldNotes.tag} cloned at ${fieldNotes.commit}`);
}

// Fails the build on a schemaVersion, guard kind or rule key Atlas doesn't implement.
const source = vendorPath("field-notes", "rules", "lint-rules.json");
const rules = loadRules(JSON.parse(readFileSync(source, "utf8")));
mkdirSync(dirname(dataPath("lint-rules.json")), { recursive: true });
copyFileSync(source, dataPath("lint-rules.json"));
console.log(`wrote data/lint-rules.json (${rules.length} rules)`);
