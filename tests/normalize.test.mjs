import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeFeed,
  normalizeDetail,
  normalizeMenus,
  normalizeMembership,
  normalizeFolders,
} from "../src/normalize.ts";
const row = {
  topicDTO: {
    entityType: "xq_topic",
    entityId: "9007199254740993123",
    showTitle: "标题",
    articleContent: "正文",
    miniImageList: ["https://example.com/a.jpg"],
    menuList: [{ key: 12, value: "AI" }],
    likeCount: 3,
  },
  topicUserDTO: { name: "作者", avatar: "https://example.com/avatar" },
  detailUrl: "https://scys.com/articleDetail/xq_topic/9007199254740993123",
};
test("real nested response preserves IDs, nullable counts and thumbnail", () => {
  const p = normalizeFeed({ items: [row] }).items[0];
  assert.equal(p.entityId, row.topicDTO.entityId);
  assert.equal(p.title, "标题");
  assert.equal(p.author.name, "作者");
  assert.equal(p.images[0], "https://example.com/a.jpg");
  assert.equal(p.counts.comments, null);
  assert.equal(p.counts.likes, 3);
  assert.deepEqual(p.tags, [{ id: "12", name: "AI" }]);
  assert.equal(normalizeFeed({ items: [row] }).total, null);
});
test("unsafe IDs and malformed protocol payloads are rejected", () => {
  assert.throws(() =>
    normalizeFeed({
      items: [
        {
          ...row,
          topicDTO: {
            ...row.topicDTO,
            entityId: Number("9007199254740993123"),
          },
        },
      ],
    }),
  );
  assert.throws(() => normalizeFeed({ error: "permission denied" }));
});
test("detail prefers nonempty merged body and falls back to ordinary body", () => {
  assert.equal(
    normalizeDetail({
      ...row,
      topicDTO: { ...row.topicDTO, articleContentContainFeishuDoc: "飞书全文" },
    }).body,
    "飞书全文",
  );
  assert.equal(
    normalizeDetail({
      ...row,
      topicDTO: { ...row.topicDTO, articleContentContainFeishuDoc: "" },
    }).body,
    "正文",
  );
});
test("menus accept official array or items and drop unsafe URLs", () => {
  assert.deepEqual(normalizeMenus([{ menuId: "12", menuName: "AI" }]), [
    { id: "12", name: "AI" },
  ]);
  assert.equal(
    normalizeDetail({ ...row, detailUrl: "javascript:alert(1)" }).url,
    null,
  );
});

test("plain text excerpts show quotation marks without interpreting HTML or rewriting the reader", () => {
  const articleContent = "&ldquo;项目&rdquo;&hellip; &lt;img&gt;";
  const item = { ...row, topicDTO: { ...row.topicDTO, articleContent } };
  assert.equal(normalizeFeed({ items: [item] }).items[0].body, "“项目”… &lt;img&gt;");
  assert.equal(normalizeDetail(item).body, articleContent);
});

test("post identity prefers the union ID and never mistakes a local user ID for it", () => {
  const author = (fields) => normalizeDetail({ ...row, topicUserDTO: fields }).author;
  const unionUserId = "9007199254740993123";
  assert.deepEqual(author({ unionUserId, groupNumber: "123" }).ref, { unionUserId });
  assert.deepEqual(author({ userId: "456", groupNumber: 123 }).ref, { xqGroupNumber: "123" });
  assert.equal(author({ userId: "456", unionUserId: Number(unionUserId), groupNumber: "0" }).ref, undefined);
});

test("favorite folders preserve exact IDs, zero counts and an empty membership", () => {
  const id = "9007199254740993123";
  assert.deepEqual(normalizeFolders({ items: [{ id, folderName: " 选题 ", favoriteCount: 0 }] }), [
    { id, name: "选题", count: 0, isDefault: false },
  ]);
  assert.deepEqual(normalizeMembership({ favorited: false }), { favorited: false, folderIds: [] });
  for (const invalid of [{}, { favorited: true }, { favorited: true, folderIds: [Number(id)] }]) {
    assert.throws(() => normalizeMembership(invalid), { code: "INVALID_RESPONSE" });
  }
  assert.throws(() => normalizeFolders({ items: [{ id: "0" }] }), { code: "INVALID_RESPONSE" });
});
