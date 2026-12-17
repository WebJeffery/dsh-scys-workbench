import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTopicQuery } from "../src/query.ts";
const now = Date.parse("2026-11-26T12:00:00+08:00");
test("unfiltered all visibly applies 30 Beijing calendar days", () => {
  const q = buildTopicQuery({ kind: "all" }, now);
  assert.deepEqual(q.effectiveRange, {
    startDate: "2026-10-28",
    endDate: "2026-11-26",
    implicit: true,
  });
  assert.equal(
    q.args.gmtCreateStart,
    Date.parse("2026-10-28T00:00:00+08:00") / 1000,
  );
  assert.equal(
    q.args.gmtCreateEnd,
    Date.parse("2026-11-26T23:59:59+08:00") / 1000,
  );
  assert.equal(q.args.pageSize, 10);
});
test("filters are real IDs and strings; valid filters need no implicit window", () => {
  for (const filter of [
    { kind: "hot" },
    { kind: "digested" },
    { source: "followed" },
    { menuId: "2488550" },
    { keyword: " AI " },
  ])
    assert.equal(buildTopicQuery(filter, now).effectiveRange, null);
  assert.deepEqual(
    buildTopicQuery({ menuId: "2488550" }, now).args.includeMenuIdList,
    ["2488550"],
  );
  assert.equal(buildTopicQuery({ keyword: " AI " }, now).args.keyword, "AI");
  assert.equal(
    buildTopicQuery({ source: "followed" }, now).args.isMyFollowedUser,
    true,
  );
});
test("dates and pagination reject invalid values", () => {
  const q = buildTopicQuery(
    {
      kind: "hot",
      startDate: "2026-11-26",
      endDate: "2026-11-26",
      orderBy: "gmt_digested",
      pageIndex: 2,
    },
    now,
  );
  assert.equal(q.args.gmtCreateStart, 1795622400);
  assert.equal(q.args.gmtCreateEnd, 1795708799);
  assert.equal(q.args.pageIndex, 2);
  for (const input of [
    { startDate: "2026-02-30" },
    { startDate: "2026-11-26", endDate: "2026-11-25" },
    { pageIndex: 0 },
    { pageIndex: 1.5 },
    { orderBy: "likes" },
    { kind: "madeup" },
  ])
    assert.throws(() => buildTopicQuery(input, now));
});
test("malformed calendar months remain query validation errors", () => {
  assert.throws(
    () => buildTopicQuery({ startDate: "2026-99-01" }, now),
    (e) => e.code === "INVALID_QUERY" && e.status === 400,
  );
});
test("multiple selected tags intersect and are valid without a hidden default date", () => {
  const q = buildTopicQuery(
    {
      kind: "all",
      tagIds: ["387781", "3544964", "2488550", "2488550"],
      keyword: " 测试 ",
    },
    now,
  );
  assert.deepEqual(q.args.mustMenuIdList, ["387781", "3544964", "2488550"]);
  assert.equal(q.args.includeMenuIdList, undefined);
  assert.equal(q.effectiveRange, null);
  assert.equal(q.args.keyword, "测试");
  assert.equal(
    buildTopicQuery({ kind: "all", tagIds: ["2488550"] }, now).effectiveRange,
    null,
  );
});
test("invalid multi-tag queries fail validation instead of broadening to all posts", () => {
  for (const tagIds of [
    "12",
    [12],
    ["invalid"],
    Array.from({ length: 101 }, (_, i) => String(i + 1)),
  ])
    assert.throws(
      () => buildTopicQuery({ tagIds }, now),
      (e) => e.code === "INVALID_QUERY",
    );
  assert.throws(
    () => buildTopicQuery({ tagIds: ["12"], menuId: "13" }, now),
    (e) => e.code === "INVALID_QUERY",
  );
});

test("author timelines use a single exact ID and have no implicit date or hot filter", () => {
  const author = { unionUserId: "9007199254740993123" };
  const query = buildTopicQuery({ author }, now);
  assert.deepEqual(query.args, {
    targetUserId: author.unionUserId, pageSize: 10, pageIndex: 1,
    displayMode: 2, orderBy: "gmt_create",
  });
  assert.equal(query.effectiveRange, null);
  const groupQuery = buildTopicQuery({
    author: { xqGroupNumber: "144257" }, pageIndex: 2, kind: "digested",
    keyword: " skill ", startDate: "2026-11-26",
  });
  assert.equal(groupQuery.args.targetXqGroupNumber, "144257");
  assert.equal(groupQuery.args.targetUserId, undefined);
  assert.equal(groupQuery.args.pageIndex, 2);
  assert.equal(groupQuery.args.isDigested, true);
  assert.equal(groupQuery.args.keyword, "skill");
  assert.equal(groupQuery.effectiveRange.implicit, false);
  for (const invalid of [null, {}, { unionUserId: 123 }, { unionUserId: "0" },
    { xqGroupNumber: "" }, { ...author, xqGroupNumber: "1" }]) {
    assert.throws(() => buildTopicQuery({ author: invalid }), { code: "INVALID_QUERY" });
  }
  assert.throws(() => buildTopicQuery({ author, source: "followed" }), { code: "INVALID_QUERY" });
});

test("favorites use collection time with no implicit filters, source or sort conflicts", () => {
  const folderId = "9007199254740993123";
  const query = buildTopicQuery({ source: "favorites", folderId, keyword: " FDE ", pageIndex: 2 });
  assert.equal(query.effectiveRange, null);
  assert.deepEqual(query.args, {
    pageIndex: 2, pageSize: 10, displayMode: 2, isFavorite: true, folderId, keyword: "FDE",
  });
  assert.deepEqual(buildTopicQuery({ source: "favorites" }).args, {
    pageIndex: 1, pageSize: 10, displayMode: 2, isFavorite: true,
  });
  for (const patch of [{ folderId: 42 }, { folderId: "0" }, { folderId: "1 " },
    { author: { unionUserId: "4" } }, { orderBy: "gmt_create" }, { kind: "hot" },
    { tagIds: ["1"] }, { startDate: "2026-12-15" }]) {
    assert.throws(() => buildTopicQuery({ source: "favorites", ...patch }), { code: "INVALID_QUERY" });
  }
  assert.throws(() => buildTopicQuery({ source: "followed", folderId }), { code: "INVALID_QUERY" });
});
