import { record, type FeedQuery, type Post } from "../contracts.ts";
import { PLUGIN_ID } from "../plugin.ts";
import { buildTopicQuery, parseAuthorRef } from "../query.ts";

const storageKey = `${PLUGIN_ID}:browsing-state`;
export type PostRef = Pick<Post, "entityId" | "entityType">;

export interface BrowsingView {
  query?: FeedQuery;
  article: PostRef | null;
  listScroll: number;
  articleScroll: number;
}

interface BrowsingState extends BrowsingView {
  origin?: BrowsingView;
}

const initialState: BrowsingState = {
  article: null,
  listScroll: 0,
  articleScroll: 0,
};

const queryFields = [
  "source",
  "folderId",
  "kind",
  "keyword",
  "menuId",
  "tagIds",
  "startDate",
  "endDate",
  "orderBy",
  "pageIndex",
] as const satisfies readonly (keyof FeedQuery)[];

function queryState(input: unknown): FeedQuery | undefined {
  const fields = record(input);
  if (fields !== input) return undefined;
  try {
    const query: FeedQuery = Object.fromEntries(
      queryFields
        .filter((key) => fields[key] !== undefined)
        .map((key) => [key, fields[key]]),
    );
    if (fields.author !== undefined)
      query.author = parseAuthorRef(fields.author);
    buildTopicQuery(query);
    return query;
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

function view(input: unknown): BrowsingView {
  const data = record(input);
  return {
    query: queryState(data.query),
    article: postRef(data.article),
    listScroll: scrollOffset(data.listScroll),
    articleScroll: scrollOffset(data.articleScroll),
  };
}

export function serializeBrowsingState(state: BrowsingState): string {
  return JSON.stringify({
    ...view(state),
    origin: state.origin && view(state.origin),
    version: 1,
  });
}

export function parseBrowsingState(raw: string): BrowsingState | undefined {
  try {
    const data = record(JSON.parse(raw));
    if (data.version !== 1) return undefined;
    const current = view(data);
    const origin = view(data.origin);
    return current.query?.author && origin.query && !origin.query.author
      ? { ...current, origin }
      : current;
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
