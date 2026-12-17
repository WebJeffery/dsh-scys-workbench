import type { CommentPage, CommentSort } from "../contracts.ts";
import type { FeishuReadiness, FeishuStatus } from "../feishu.ts";
import { API_PATH } from "../plugin.ts";
import type { PostRef } from "./browsing-state.ts";
import { parseTagPreferences } from "../tags.ts";
import type { TagPreferences } from "../tags.ts";
import type {
  LocalAuthor,
  LocalFollows,
  FavoriteFolder,
  FavoriteMembership,
  AuthorRef,
  AuthorProfile,
  FeedQuery,
  FeedPage,
  EffectiveRange,
  Menu,
  Post,
} from "../contracts.ts";
export interface Status {
  configured: boolean;
  endpoint?: string | null;
  state: string;
  auth?: "oauth" | "manual";
  authorization?: { state: string; message?: string };
  error?: { code: string; message: string };
}
export class ApiError extends Error {
  code: string;
  retryAfterSeconds?: number;
  constructor(value: {
    message?: string;
    code?: string;
    retryAfterSeconds?: number;
  }) {
    super(value.message ?? "请求失败，请重试");
    this.code = value.code ?? "REQUEST_FAILED";
    this.retryAfterSeconds = value.retryAfterSeconds;
  }
}
export function createApi(request: typeof fetch = (...args) => fetch(...args)) {
  async function call<T>(
    path: string,
    method = "GET",
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const res = await request(API_PATH + path, {
      method,
      signal,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok)
      throw new ApiError(
        data?.error ?? { message: `请求失败（HTTP ${res.status}）` },
      );
    if (data === null)
      throw new ApiError({ message: "工作台接口返回了无效响应" });
    return data;
  }
  return {
    feishuStatus: (signal?: AbortSignal) =>
      call<FeishuStatus>("/feishu", "GET", undefined, signal),
    checkFeishu: () => call<FeishuReadiness>("/feishu/check"),
    startFeishu: () => call<FeishuStatus>("/feishu", "POST"),
    cancelFeishu: () => call<FeishuStatus>("/feishu", "DELETE"),
    enableKnowledge: (sessionId: string) =>
      call<{ enabled: true }>("/knowledge-session", "POST", { sessionId }),
    tagPreferences: (signal?: AbortSignal) =>
      call<TagPreferences>("/tag-preferences", "GET", undefined, signal).then(
        parseTagPreferences,
      ),
    saveTagPreferences: (preferences: TagPreferences, signal?: AbortSignal) =>
      call<TagPreferences>("/tag-preferences", "PUT", preferences, signal).then(
        parseTagPreferences,
      ),
    oauthStart: (signal?: AbortSignal) =>
      call<{ state: string; authorizationUrl?: string }>(
        "/oauth/start",
        "POST",
        {},
        signal,
      ),
    oauthCancel: () => call<Status>("/oauth/cancel", "POST", {}),
    status: (signal?: AbortSignal) =>
      call<Status>("/status", "GET", undefined, signal),
    save: (config: unknown, signal?: AbortSignal) =>
      call<Status>("/config", "PUT", { config }, signal),
    remove: (signal?: AbortSignal) =>
      call<Status>("/config", "DELETE", undefined, signal),
    connect: (signal?: AbortSignal) =>
      call<Status>("/connect", "POST", {}, signal),
    menus: (signal?: AbortSignal) =>
      call<Menu[]>("/menus", "GET", undefined, signal),
    localFollows: (signal?: AbortSignal) =>
      call<LocalFollows>("/local-follows", "GET", undefined, signal),
    setLocalFollow: (account: string, author: LocalAuthor, following: boolean, signal?: AbortSignal) =>
      call<LocalFollows>("/local-follows", "PUT", { account, author, following }, signal),
    favoriteFolders: (signal?: AbortSignal) =>
      call<FavoriteFolder[]>("/favorites/folders", "GET", undefined, signal),
    favoriteStatus: ({ entityType, entityId }: PostRef, signal?: AbortSignal) =>
      call<FavoriteMembership>("/favorites/status", "POST", { entityType, entityId }, signal),
    saveFavorite: ({ entityType, entityId }: PostRef, folderId: string, action: "add" | "move" | "copy") =>
      call<{ ok: true }>(action === "add" ? "/favorites/add" : "/favorites/move", "POST", {
        entityType, entityId, folderId, keepExistingFolders: action === "copy",
      }),
    profile: (author: AuthorRef, signal?: AbortSignal) =>
      call<AuthorProfile>("/profile", "POST", author, signal),
    topics: (query: FeedQuery, signal?: AbortSignal) =>
      call<FeedPage & { effectiveRange: EffectiveRange | null }>(
        "/topics",
        "POST",
        query,
        signal,
      ),
    comments: ({ entityId, entityType }: PostRef, page: number, sort: CommentSort, signal?: AbortSignal) =>
      call<CommentPage>(
        "/topics/comments?" + new URLSearchParams({ entityId, entityType, page: String(page), sort: String(sort) }),
        "GET",
        undefined,
        signal,
      ),
    document: ({ entityId, entityType }: PostRef, signal: AbortSignal) =>
      call<{ xml: string | null }>(
        "/topics/document?" + new URLSearchParams({ entityId, entityType }),
        "GET",
        undefined,
        signal,
      ),
    detail: (post: PostRef, signal?: AbortSignal) =>
      call<Post>(
        "/topics/detail?" +
          new URLSearchParams({
            entityId: post.entityId,
            entityType: post.entityType,
          }),
        "GET",
        undefined,
        signal,
      ),
  };
}
export type Api = ReturnType<typeof createApi>;
