import { readFileSync } from "node:fs";
import { dataPath } from "../paths.ts";
import type { ApiIndex } from "./types.ts";

let cached: ApiIndex | undefined;

/** data/api-index.json, read once. */
export function loadIndex(): ApiIndex {
  cached ??= JSON.parse(readFileSync(dataPath("api-index.json"), "utf8")) as ApiIndex;
  return cached;
}

/** data/search-index.json, MiniSearch's serialized index, as text for MiniSearch.loadJSON. */
export function loadSearchIndex(): string {
  return readFileSync(dataPath("search-index.json"), "utf8");
}
