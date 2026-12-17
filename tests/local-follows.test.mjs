import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, stat, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFollowStore } from "../src/local-follows.ts";
import { authorKey, sameAuthor, officialProfileUrl } from "../src/authors.ts";

const owner = { unionUserId: "1700", xqGroupNumber: "777" };
const author = {
  ref: { unionUserId: "9007199254740993123" }, groupNumber: "123",
  avatar: "https://example.org/avatar", name: "作者",
};
const other = { ref: { xqGroupNumber: "456" }, name: "作者", avatar: null };
const signal = new AbortController().signal;
const request = (author, following = true) => ({ account: "user-1700", author, following });

test("author identity bridges the group-only form without mixing nicknames or unsafe links", () => {
  assert.ok(sameAuthor(author, { ref: { xqGroupNumber: "123" } }));
  assert.ok(!sameAuthor(author, other));
  assert.ok(!sameAuthor(author, { ref: { unionUserId: "555" }, groupNumber: "123" }));
  assert.equal(authorKey(other), "group-456");
  assert.equal(officialProfileUrl(author), "https://scys.com/personal/9007199254740993123?number=123");
  assert.equal(officialProfileUrl(other), undefined);
  assert.equal(officialProfileUrl({ ref: { unionUserId: "../unsafe" } }), undefined);
});

test("local follows persist, isolate accounts, and serialize updates across windows", async t => {
  const root = await mkdtemp(join(tmpdir(), "scys-local-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const first = createFollowStore(root, owner);
  const second = createFollowStore(root, owner);
  const different = createFollowStore(root, { unionUserId: "11" });
  await Promise.all([
    first.update(request(author), signal),
    second.update(request(other), signal),
  ]);
  assert.equal((await second.read()).authors.length, 2);
  const state = await first.update(request({ ...author, name: "新昵称", secret: "ignored" }), signal);
  assert.deepEqual(state.authors, [{ ...author, name: "新昵称" }, { ...other, groupNumber: "456" }]);
  assert.equal((await different.read()).authors.length, 0);
  await assert.rejects(different.update(request(author), signal), { code: "ACCOUNT_CHANGED" });
  await first.update(request({ ...author, ref: { xqGroupNumber: "123" } }, false), signal);
  assert.deepEqual((await createFollowStore(root, owner).read()).authors.map(authorKey), ["group-456"]);
  const file = join(root, "local-follows", "user-1700.json");
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  await writeFile(file, "broken");
  await assert.rejects(first.update(request(author), signal), { code: "LOCAL_FOLLOWS_INVALID" });
  assert.equal(await readFile(file, "utf8"), "broken");
});

test("reject missing account IDs, self follows and invalid operations", async t => {
  const root = await mkdtemp(join(tmpdir(), "scys-local-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.throws(() => createFollowStore(root, { unionUserId: "../nobody" }), { code: "MISSING_ACCOUNT" });
  const store = createFollowStore(root, owner);
  for (const invalid of [
    request({ ...author, ref: { unionUserId: "1700" } }),
    request({ ...author, ref: { xqGroupNumber: "777" } }),
    request({ ...author, ref: {} }), request(author, "false"),
  ]) await assert.rejects(store.update(invalid, signal), { code: "INVALID_QUERY" });
  assert.deepEqual((await store.read()).authors, []);
});
