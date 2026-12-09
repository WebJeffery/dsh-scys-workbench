import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyTag,
  groupTags,
  reconcileTagSelection,
  selectTag,
  parseTagPreferences,
  defaultTagPreferences,
} from "../src/tags.ts";
const menus = [
  { id: "1", name: "小红书" },
  { id: "2", name: "电商" },
  { id: "3", name: "AI" },
  { id: "4", name: "亦仁" },
  { id: "5", name: "公众号" },
];
test("screenshot taxonomy uses actual returned tags; unknown tags stay available under other", () => {
  const prefs = defaultTagPreferences();
  assert.equal(classifyTag(menus[0], prefs), "platform");
  assert.equal(classifyTag(menus[1], prefs), "project");
  assert.equal(classifyTag(menus[2], prefs), "skill");
  assert.equal(classifyTag(menus[3], prefs), "other");
  const groups = groupTags(menus, prefs);
  assert.deepEqual(
    groups.platform.map((t) => t.id),
    ["1", "5"],
  );
  assert.ok(
    !Object.values(groups)
      .flat()
      .some((t) => t.name === "Reddit"),
  );
});
test("one tag per group preserves other groups and resets by group", () => {
  const p = defaultTagPreferences();
  assert.deepEqual(selectTag(["1", "2", "3"], "platform", "5", menus, p), [
    "2",
    "3",
    "5",
  ]);
  assert.deepEqual(selectTag(["1", "2"], "platform", "", menus, p), ["2"]);
  assert.deepEqual(selectTag(["1"], "platform", "1", menus, p), []);
});
test("hidden, pinned, regrouped, and stale tags are reconciled without hidden active filters", () => {
  const p = parseTagPreferences({
    revision: 2,
    pinned: ["5"],
    hidden: ["1"],
    groups: { 3: "platform" },
  });
  assert.deepEqual(
    groupTags(menus, p).platform.map((t) => t.id),
    ["5", "3"],
  );
  assert.deepEqual(
    reconcileTagSelection(["1", "2", "3", "5", "99"], menus, p),
    ["2", "3"],
  );
  assert.equal(classifyTag(menus[2], p), "platform");
});
test("tag preference validation rejects invalid IDs, groups and versions", () => {
  for (const v of [
    { revision: -1 },
    { revision: 1, pinned: ["x"] },
    { revision: 1, hidden: [2] },
    { revision: 1, groups: { 1: "invented" } },
    { revision: 1, groups: [] },
    { revision: 1, pinned: "1" },
  ])
    assert.throws(() => parseTagPreferences(v));
  assert.deepEqual(
    parseTagPreferences({
      revision: 0,
      pinned: ["1", "1"],
      hidden: ["1"],
      groups: {},
    }),
    { revision: 0, pinned: [], hidden: ["1"], groups: {} },
  );
});
test("real post-discovered tags retain their metadata when managed outside the top100", async () => {
  const p = parseTagPreferences({
    revision: 1,
    pinned: ["499"],
    knownTags: [
      { id: "499", name: "冷门实践" },
      { id: "1", name: "过时名称" },
    ],
  });
  assert.equal(p.knownTags[0].name, "冷门实践");
  const { mergeTagCatalogue } = await import("../src/tags.ts");
  assert.deepEqual(
    mergeTagCatalogue(menus, p.knownTags).map((tag) => tag.name),
    ["小红书", "电商", "AI", "亦仁", "公众号", "冷门实践"],
  );
  for (const knownTags of [
    [{ id: "499", name: "" }],
    [{ id: "x", name: "坏标签" }],
    "bad",
  ])
    assert.throws(() => parseTagPreferences({ revision: 0, knownTags }));
});
