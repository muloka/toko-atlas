import { test } from "node:test";
import assert from "node:assert/strict";
import { assertPinnedCommit, readConfig } from "../src/config.ts";

const PINNED = "640519e94e531ef7759c814eee5b6e754a27a6fd";

test("readConfig gives the field-notes pin", () => {
  const { fieldNotes } = readConfig();
  assert.equal(fieldNotes.tag, "v5.17.0");
  assert.equal(fieldNotes.commit, PINNED);
  assert.equal(fieldNotes.repo, "https://github.com/muloka/figma-plugin-field-notes");
});

test("assertPinnedCommit passes on the pinned SHA", () => {
  assert.doesNotThrow(() => assertPinnedCommit(PINNED, readConfig().fieldNotes));
});

test("assertPinnedCommit throws on another SHA, naming both", () => {
  const other = "0".repeat(40);
  assert.throws(
    () => assertPinnedCommit(other, readConfig().fieldNotes),
    (err: unknown) => err instanceof Error && err.message.includes(other) && err.message.includes(PINNED),
  );
});
