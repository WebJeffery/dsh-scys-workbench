import { ScysError, record, type AuthorRef } from "./contracts.ts";
import type { FeedQuery, EffectiveRange } from "./contracts.ts";
// The profile tool defaults to the signed-in user if neither ID is passed.
export function parseAuthorRef(input: unknown): AuthorRef {
  const { unionUserId, xqGroupNumber } = record(input);
  const valid = (value: unknown): value is string =>
    typeof value === "string" && /^[1-9]\d{0,39}$/.test(value);
  if (valid(unionUserId) && xqGroupNumber === undefined) return { unionUserId };
  if (valid(xqGroupNumber) && unionUserId === undefined) return { xqGroupNumber };
  throw new ScysError("INVALID_QUERY", "作者标识无效");
}

export function favoriteId(input: unknown): string {
  if (typeof input !== "string" || !/^[1-9]\d{0,39}$/.test(input))
    throw new ScysError("INVALID_QUERY", "收藏夹或帖子标识无效");
  return input;
}

function day(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value + "T00:00:00Z")) ||
    new Date(value + "T00:00:00Z").toISOString().slice(0, 10) !== value
  )
    throw new ScysError("INVALID_QUERY", "请选择有效日期");
  return value;
}
export function buildTopicQuery(
  q: FeedQuery,
  now = Date.now(),
): { args: Record<string, unknown>; effectiveRange: EffectiveRange | null } {
  if (!q || typeof q !== "object" || Array.isArray(q))
    throw new ScysError("INVALID_QUERY", "查询格式无效");
  const author = q.author === undefined ? undefined : parseAuthorRef(q.author);
  const favorites = q.source === "favorites";
  const kind = q.kind ?? (author || favorites ? "all" : "hot"),
    source = q.source ?? "all",
    orderBy = q.orderBy ?? "gmt_create",
    page = q.pageIndex ?? 1;
  if (
    !["all", "hot", "digested"].includes(kind) ||
    !["all", "followed", "favorites"].includes(source) ||
    !["gmt_create", "gmt_digested", "gmt_win_bid"].includes(orderBy) ||
    !Number.isSafeInteger(page) ||
    page < 1
  )
    throw new ScysError("INVALID_QUERY", "筛选或页码无效");
  if (
    (q.keyword !== undefined && typeof q.keyword !== "string") ||
    (q.menuId !== undefined && typeof q.menuId !== "string")
  )
    throw new ScysError("INVALID_QUERY", "分类和搜索词无效");
  if (
    q.tagIds !== undefined &&
    (!Array.isArray(q.tagIds) ||
      q.tagIds.length > 100 ||
      q.tagIds.some((id) => typeof id !== "string" || !/^\d{1,40}$/.test(id)))
  )
    throw new ScysError("INVALID_QUERY", "标签筛选无效");
  const tagIds = [...new Set(q.tagIds ?? [])];
  if (tagIds.length && q.menuId)
    throw new ScysError("INVALID_QUERY", "请勿混用单分类和多标签查询");
  const args: Record<string, unknown> = {
    pageIndex: page,
    pageSize: 10,
    displayMode: 2,
    ...(favorites ? { isFavorite: true } : { orderBy }),
  };
  if (favorites && (author || q.orderBy !== undefined || kind !== "all" ||
      tagIds.length || q.menuId || q.startDate || q.endDate))
    throw new ScysError("INVALID_QUERY", "收藏仅支持按关键词和收藏夹筛选");
  if (q.folderId !== undefined) {
    if (!favorites) throw new ScysError("INVALID_QUERY", "仅收藏列表可指定收藏夹");
    args.folderId = favoriteId(q.folderId);
  }
  if (author) {
    if (source === "followed")
      throw new ScysError("INVALID_QUERY", "不能同时查询作者和关注列表");
    if ("unionUserId" in author) args.targetUserId = author.unionUserId;
    else args.targetXqGroupNumber = author.xqGroupNumber;
  }
  const keyword = q.keyword?.trim();
  if (keyword) {
    if (keyword.length > 500)
      throw new ScysError("INVALID_QUERY", "搜索词过长");
    args.keyword = keyword;
  }
  if (q.menuId) {
    if (!/^\d+$/.test(q.menuId))
      throw new ScysError("INVALID_QUERY", "分类无效");
    args.includeMenuIdList = [q.menuId];
  }
  if (tagIds.length) args.mustMenuIdList = tagIds;
  if (source === "followed") args.isMyFollowedUser = true;
  if (kind === "hot") args.isHot = true;
  if (kind === "digested") args.isDigested = true;
  let start = q.startDate ? day(q.startDate) : "",
    end = q.endDate ? day(q.endDate) : "",
    implicit = false;
  if (start && end && start > end)
    throw new ScysError("INVALID_QUERY", "开始日期不能晚于结束日期");
  if (
    !start &&
    !end &&
    !keyword &&
    !author &&
    !q.menuId &&
    !tagIds.length &&
    source === "all" &&
    kind === "all" &&
    orderBy === "gmt_create"
  ) {
    end = new Date(now + 8 * 3600_000).toISOString().slice(0, 10);
    start = new Date(Date.parse(end + "T00:00:00Z") - 29 * 86400_000)
      .toISOString()
      .slice(0, 10);
    implicit = true;
  }
  if (start) args.gmtCreateStart = Date.parse(start + "T00:00:00+08:00") / 1000;
  if (end) args.gmtCreateEnd = Date.parse(end + "T23:59:59+08:00") / 1000;
  return {
    args,
    effectiveRange:
      start || end ? { startDate: start, endDate: end, implicit } : null,
  };
}
