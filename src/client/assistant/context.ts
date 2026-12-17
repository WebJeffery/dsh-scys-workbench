import type { Post, FeedQuery } from "../../contracts.ts";
import type { AssistantContext } from "../../assistant/contracts.ts";
export function articleContext(post: Post): AssistantContext {
  return {
    kind: "article",
    title: post.title || "当前文章",
    completeness: "full",
    posts: [evidence(post)],
  };
}
export function feedContext(posts: Post[], query: FeedQuery): AssistantContext {
  return {
    kind: "feed",
    title: query.source === "favorites"
      ? query.keyword ? "收藏搜索：" + query.keyword : "我的收藏"
      : query.keyword ? `搜索：${query.keyword}` : "当前列表",
    completeness: "summary",
    posts: posts
      .slice(0, 10)
      .map((p) => ({ ...evidence(p), body: p.body.slice(0, 2000) })),
  };
}
function evidence(post: Post) {
  return {
    entityId: post.entityId,
    entityType: post.entityType,
    title: post.title,
    body: post.body,
    author: post.author.name,
    url: post.url,
    tags: post.tags.map((t) => t.name),
  };
}
