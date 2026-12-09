import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseBrowsingState,
  serializeBrowsingState,
} from "../src/client/browsing-state.ts";

test("restores the article id, filtered page and independent scroll positions", () => {
  const state = {
    query: { kind: "digested", keyword: "测试", tagIds: ["12"], pageIndex: 3 },
    article: {
      entityId: "45548145425184588",
      entityType: "xq_topic",
      body: "private body",
    },
    listScroll: 260,
    articleScroll: 830,
  };
  const raw = serializeBrowsingState(state);
  assert.ok(!raw.includes("private body"));
  assert.deepEqual(parseBrowsingState(raw), {
    ...state,
    article: { entityId: "45548145425184588", entityType: "xq_topic" },
  });
});

test("ignores invalid storage and recovers valid navigation independently", () => {
  assert.equal(parseBrowsingState("invalid"), undefined);
  assert.equal(parseBrowsingState('{"version":2}'), undefined);
  assert.deepEqual(
    parseBrowsingState(
      JSON.stringify({
        version: 1,
        query: { pageIndex: 0 },
        article: { entityType: "../unknown", entityId: "1" },
        listScroll: -1,
        articleScroll: "infinity",
      }),
    ),
    { query: undefined, article: null, listScroll: 0, articleScroll: 0 },
  );
});
