import { findFeishuDocument } from "./feishu-document.ts";
import { record, text, safeUrl, ScysError } from "./contracts.ts";
import type { FavoriteFolder, FavoriteMembership, Author, AuthorProfile, CommentPage, PostComment, Post, FeedPage, Menu } from "./contracts.ts";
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
function positiveId(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isSafeInteger(value)) value = String(value);
  return typeof value === "string" && /^[1-9]\d{0,39}$/.test(value) ? value : undefined;
}
function normalizeAuthor(u: Record<string, unknown>): Author {
  const unionUserId = positiveId(u.unionUserId);
  const groupNumber = positiveId(u.groupNumber ?? u.xqGroupNumber);
  return {
    name: text(u.name) || "圈友",
    avatar: safeUrl(u.avatar),
    groupNumber,
    ref: unionUserId ? { unionUserId } : groupNumber ? { xqGroupNumber: groupNumber } : undefined,
  };
}
export function normalizeProfile(raw: unknown): AuthorProfile {
  const u = record(raw);
  if (!text(u.userName) && !positiveId(u.unionUserId) && !positiveId(u.xqGroupNumber))
    throw new ScysError("INVALID_RESPONSE", "用户资料格式无效", 502);
  return {
    unionUserId: positiveId(u.unionUserId),
    name: text(u.userName),
    avatar: safeUrl(u.avatar),
    groupNumber: positiveId(u.xqGroupNumber),
    introduction: text(u.introduction).trim(),
    location: [u.province, u.city, u.district].map(text).filter(Boolean).join(" / "),
    gender: text(u.gender),
    following: count(u.followCount),
    followers: count(u.followerCount),
    likesAndCoins: count(u.totalLikeAndCoinCount),
    followed: u.followStatus === 2,
  };
}

export function normalizeDetail(raw: unknown): Post {
  const r = record(raw),
    t = record(r.topicDTO),
    u = record(r.topicUserDTO);
  const entityType = text(t.entityType);
  const mainBody = text(t.articleContent);
  const mergedBody = text(t.articleContentContainFeishuDoc);
  const documentUrl = mergedBody.trim() ? findFeishuDocument(mainBody) : undefined;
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
    body: mergedBody.trim() ? mergedBody : mainBody,
    ...(documentUrl ? { documentUrl } : {}),
    author: normalizeAuthor(u),
    createdAt: count(t.gmtCreate),
    favorited: t.isFavorite === true || t.isFavorite === 1,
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
// Excerpts are plain text. Keep the Markdown source used by the reader intact.
const punctuation: Record<string, string> = {
  ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", hellip: "…",
  mdash: "—", ndash: "–", nbsp: " ", quot: '"', "#39": "'",
};
function excerptText(value: string) {
  return value.replace(/&([a-z]+|#39);/g, (match, name: string) => Object.hasOwn(punctuation, name) ? punctuation[name] : match);
}
export function normalizeFeed(raw: unknown): FeedPage {
  const r = record(raw);
  if (!Array.isArray(r.items))
    throw new ScysError("INVALID_RESPONSE", "列表数据格式无效", 502);
  return {
    items: r.items.map((row) => {
      const post = normalizeDetail(row);
      return { ...post, title: excerptText(post.title), body: excerptText(post.body) };
    }),
    total: count(r.total),
    hasNext: r.items.length >= 10,
  };
}

function folderId(input: unknown): string {
  const value = positiveId(input);
  if (!value) throw new ScysError("INVALID_RESPONSE", "收藏夹标识无效", 502);
  return value;
}

export function normalizeFolders(raw: unknown): FavoriteFolder[] {
  const items = Array.isArray(raw) ? raw : record(raw).items;
  if (!Array.isArray(items))
    throw new ScysError("INVALID_RESPONSE", "收藏夹列表格式无效", 502);
  return items.map((item) => {
    const folder = record(item);
    return {
      id: folderId(folder.id),
      name: text(folder.folderName).trim() || "未命名收藏夹",
      count: count(folder.favoriteCount),
      isDefault: folder.isDefault === 1 || folder.isDefault === true,
    };
  });
}

export function normalizeMembership(raw: unknown): FavoriteMembership {
  const { favorited, folderIds } = record(raw);
  if (typeof favorited !== "boolean" || (favorited && !Array.isArray(folderIds)))
    throw new ScysError("INVALID_RESPONSE", "无法确认帖子收藏状态", 502);
  return { favorited, folderIds: Array.isArray(folderIds) ? folderIds.map(folderId) : [] };
}

function normalizeComment(raw: unknown): PostComment {
  const value = record(raw);
  return {
    id: id(value.commentId),
    author: text(value.userName) || "圈友",
    avatar: safeUrl(value.userAvatar),
    isAuthor: value.isAuthor === true || value.isAuthor === 1,
    replyTo: text(value.replyUserName),
    body: text(value.content)
      .replace(/<br\s*\/?\s*>|<\/(?:p|div|li)>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, entity: string) =>
        ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " })[entity] ?? "",
      )
      .trim(),
    createdAt: count(value.gmtCreate),
    likes: count(value.likeCount),
  };
}

export function normalizeComments(raw: unknown): CommentPage {
  const page = record(raw);
  if (!Array.isArray(page.items))
    throw new ScysError("INVALID_RESPONSE", "评论数据格式无效", 502);
  const items = page.items.map((entry) => {
    const value = record(entry);
    const replies = Array.isArray(value.replies) ? value.replies.map(normalizeComment) : [];
    return {
      ...normalizeComment(value),
      replies,
      repliesCount: count(value.repliesCount) ?? replies.length,
    };
  });
  return { items, total: count(page.total) ?? items.length };
}
