import { record, text, safeUrl, ScysError } from "./contracts.ts";
import type { Post, FeedPage, Menu } from "./contracts.ts";
function id(v: unknown): string {
  if (typeof v === "string" && /^\d+$/.test(v)) return v;
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0)
    return String(v);
  throw new ScysError("INVALID_RESPONSE", "帖子标识无效，请重新加载", 502);
}
function count(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}
export function normalizeMenus(raw: unknown): Menu[] {
  const rows = Array.isArray(raw) ? raw : record(raw).items;
  if (!Array.isArray(rows))
    throw new ScysError("INVALID_RESPONSE", "分类数据格式无效", 502);
  return rows
    .map((v) => {
      const r = record(v);
      return {
        id: id(r.menuId ?? r.key ?? r.id),
        name: text(r.menuName ?? r.value ?? r.name),
        ...(count(r.topicCount) !== null
          ? { topicCount: r.topicCount as number }
          : {}),
      };
    })
    .filter((v) => v.name);
}
export function normalizeDetail(raw: unknown): Post {
  const r = record(raw),
    t = record(r.topicDTO),
    u = record(r.topicUserDTO);
  const entityType = text(t.entityType);
  if (!["xq_topic", "forum_topic"].includes(entityType))
    throw new ScysError("INVALID_RESPONSE", "帖子类型无效", 502);
  const images =
    Array.isArray(t.imageList) && t.imageList.length
      ? t.imageList
      : Array.isArray(t.miniImageList)
        ? t.miniImageList
        : [];
  return {
    entityId: id(t.entityId),
    entityType,
    title: text(t.showTitle ?? t.title),
    body: text(t.articleContentContainFeishuDoc).trim()
      ? text(t.articleContentContainFeishuDoc)
      : text(t.articleContent),
    author: { name: text(u.name) || "圈友", avatar: safeUrl(u.avatar) },
    createdAt: count(t.gmtCreate),
    digested: t.isDigested === true || t.isDigested === 1,
    images: images
      .map((v) => safeUrl(typeof v === "string" ? v : record(v).url))
      .filter((v): v is string => !!v),
    tags: Array.isArray(t.menuList) ? normalizeMenus(t.menuList) : [],
    counts: {
      likes: count(t.likeCount),
      comments: count(t.commentsCount),
      coins: count(t.coinCount),
      favorites: count(t.favoriteCount),
    },
    url: safeUrl(r.detailUrl),
  };
}
export function normalizeFeed(raw: unknown): FeedPage {
  const r = record(raw);
  if (!Array.isArray(r.items))
    throw new ScysError("INVALID_RESPONSE", "列表数据格式无效", 502);
  return {
    items: r.items.map(normalizeDetail),
    total: count(r.total),
    hasNext: r.items.length >= 10,
  };
}
