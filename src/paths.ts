import { join } from "node:path";
import { fileURLToPath } from "node:url";

// This file compiles to dist/src/paths.js, two folders below the package root.
const ROOT = fileURLToPath(new URL("../..", import.meta.url));

export function packageRoot(): string {
  return ROOT;
}

/** A generated data file: data/<name>. */
export function dataPath(name: string): string {
  return join(ROOT, "data", name);
}

/** A path inside the vendor/ checkouts, such as vendorPath("field-notes", "notes"). */
export function vendorPath(...parts: string[]): string {
  return join(ROOT, "vendor", ...parts);
}
