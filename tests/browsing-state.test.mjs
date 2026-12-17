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

test("author posts and the view that opened them survive reload without storing profile data", () => {
  const state = {
    query: { author: { xqGroupNumber: "123", name: "private name" }, kind: "all", pageIndex: 2 },
    listScroll: 320, articleScroll: 0, article: null,
    origin: {
      query: { source: "followed", pageIndex: 4, kind: "hot" },
      article: { entityType: "xq_topic", entityId: "55", body: "private body" },
      listScroll: 99, articleScroll: 184,
    },
  };
  const raw = serializeBrowsingState(state);
  assert.ok(!raw.includes("private"));
  const saved = parseBrowsingState(raw);
  assert.deepEqual(saved.query.author, { xqGroupNumber: "123" });
  assert.deepEqual(saved.origin.query, state.origin.query);
  assert.equal(saved.origin.article.entityId, "55");
  assert.equal(saved.origin.articleScroll, 184);
  assert.equal(parseBrowsingState(raw.replace('"123"', '"0"')).query, undefined);
});

test("restore a favorite folder across article and author navigation", () => {
  const query = { source: "favorites", folderId: "98765432109999999", keyword: "FDE", pageIndex: 2 };
  const folder = { query, listScroll: 129, article: null, articleScroll: 0 };
  assert.deepEqual(parseBrowsingState(serializeBrowsingState(folder)), folder);
  const author = { ...folder, query: { author: { unionUserId: "3" } }, origin: folder };
  assert.deepEqual(parseBrowsingState(serializeBrowsingState(author)), author);
});
