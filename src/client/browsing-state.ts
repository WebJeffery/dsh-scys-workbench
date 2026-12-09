import { record, type FeedQuery, type Post } from "../contracts.ts";
import { PLUGIN_ID } from "../plugin.ts";
import { buildTopicQuery } from "../query.ts";

const storageKey = `${PLUGIN_ID}:browsing-state`;
export type PostRef = Pick<Post, "entityId" | "entityType">;

interface BrowsingState {
  query?: FeedQuery;
  article: PostRef | null;
  listScroll: number;
  articleScroll: number;
}

const initialState: BrowsingState = {
  article: null,
  listScroll: 0,
  articleScroll: 0,
};

function queryState(input: unknown): FeedQuery | undefined {
  const fields = record(input);
  if (fields !== input) return undefined;
  const {
    source,
    kind,
    keyword,
    menuId,
    tagIds,
    startDate,
    endDate,
    orderBy,
    pageIndex,
  } = fields as FeedQuery;
  const query = {
    source,
    kind,
    keyword,
    menuId,
    tagIds,
    startDate,
    endDate,
    orderBy,
    pageIndex,
  };
  try {
    buildTopicQuery(query);
    return Object.fromEntries(
      Object.entries(query).filter(([, value]) => value !== undefined),
    );
  } catch {
    return undefined;
  }
}

function postRef(input: unknown): PostRef | null {
  const { entityId, entityType } = record(input);
  if (
    typeof entityId !== "string" ||
    !/^\d{1,40}$/.test(entityId) ||
    (entityType !== "xq_topic" && entityType !== "forum_topic")
  )
    return null;
  return { entityId, entityType };
}

function scrollOffset(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : 0;
}

export function serializeBrowsingState(state: BrowsingState): string {
  return JSON.stringify({
    query: state.query,
    article: postRef(state.article),
    listScroll: state.listScroll,
    articleScroll: state.articleScroll,
    version: 1,
  });
}

export function parseBrowsingState(raw: string): BrowsingState | undefined {
  try {
    const data = record(JSON.parse(raw));
    if (data.version !== 1) return undefined;
    return {
      query: queryState(data.query),
      article: postRef(data.article),
      listScroll: scrollOffset(data.listScroll),
      articleScroll: scrollOffset(data.articleScroll),
    };
  } catch {
    return undefined;
  }
}

export function readBrowsingState(): BrowsingState {
  try {
    return (
      parseBrowsingState(sessionStorage.getItem(storageKey) ?? "") ??
      initialState
    );
  } catch {
    return initialState;
  }
}

export function saveBrowsingState(state: BrowsingState | null): void {
  try {
    if (state)
      sessionStorage.setItem(storageKey, serializeBrowsingState(state));
    else sessionStorage.removeItem(storageKey);
  } catch {
    // Browsing still works when browser storage is unavailable.
  }
}
