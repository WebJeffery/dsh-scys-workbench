import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTagPreferenceStore } from "../src/tag-preferences.ts";
test("tag preferences persist per account root and reject stale writes across independent instances", async () => {
  const root = await mkdtemp(join(tmpdir(), "scys-tags-"));
  try {
    const a = createTagPreferenceStore(join(root, "a")),
      a2 = createTagPreferenceStore(join(root, "a")),
      b = createTagPreferenceStore(join(root, "b"));
    const zero = await a.read();
    assert.equal(zero.revision, 0);
    const saved = await a.save({
      ...zero,
      pinned: ["12"],
      groups: { 12: "skill" },
    });
    assert.equal(saved.revision, 1);
    assert.deepEqual((await a2.read()).pinned, ["12"]);
    assert.deepEqual((await b.read()).pinned, []);
    await assert.rejects(
      () => a2.save({ ...zero, hidden: ["13"] }),
      (e) => e.code === "TAG_PREFERENCES_CONFLICT",
    );
    assert.deepEqual((await a.read()).pinned, ["12"]);
    assert.equal(
      (await stat(join(root, "a", "tag-preferences.json"))).mode & 0o777,
      0o600,
    );
    await writeFile(join(root, "a", "tag-preferences.json"), "broken");
    await assert.rejects(
      () => a.read(),
      (e) => e.code === "TAG_PREFERENCES_CORRUPT",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
