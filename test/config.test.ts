import { test } from "node:test";
import assert from "node:assert/strict";
import { assertPinnedCommit, readConfig } from "../src/config.ts";

const PINNED = "d1c642a08e44d59e07f9d9c27fe77798ca530b24";

test("readConfig gives the field-notes pin", () => {
  const { fieldNotes } = readConfig();
  assert.equal(fieldNotes.tag, "v5.9.0");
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
