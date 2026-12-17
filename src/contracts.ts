export type AuthorRef = { unionUserId: string } | { xqGroupNumber: string };
export interface Author {
  name: string;
  avatar: string | null;
  ref?: AuthorRef;
  groupNumber?: string;
}
export type LocalAuthor = Author & { ref: AuthorRef };
export interface LocalFollows {
  owner: Pick<LocalAuthor, "ref" | "groupNumber">;
  authors: LocalAuthor[];
}
export interface AuthorProfile {
  unionUserId?: string;
  name: string;
  avatar: string | null;
  groupNumber?: string;
  introduction: string;
  location: string;
  gender: string;
  following: number | null;
  followers: number | null;
  likesAndCoins: number | null;
  followed: boolean;
}
export interface FeedQuery {
  author?: AuthorRef;
  source?: "all" | "followed" | "favorites";
  folderId?: string;
  kind?: "all" | "hot" | "digested";
  keyword?: string;
  menuId?: string;
  tagIds?: string[];
  startDate?: string;
  endDate?: string;
  orderBy?: "gmt_create" | "gmt_digested" | "gmt_win_bid";
  pageIndex?: number;
}
export interface FavoriteFolder {
  id: string;
  name: string;
  count: number | null;
  isDefault: boolean;
}
export interface FavoriteMembership {
  favorited: boolean;
  folderIds: string[];
}
export interface Menu {
  id: string;
  name: string;
  topicCount?: number;
}
export interface Post {
  entityId: string;
  entityType: string;
  title: string;
  body: string;
  documentUrl?: string;
  author: Author;
  createdAt: number | null;
  digested: boolean;
  favorited?: boolean;
  images: string[];
  tags: Menu[];
  counts: {
    likes: number | null;
    comments: number | null;
    coins: number | null;
    favorites: number | null;
  };
  url: string | null;
}
export const TOPIC_COMMENT_PAGE_SIZE = 20;
export const TOPIC_COMMENT_MAX_PAGES = 10_000 / TOPIC_COMMENT_PAGE_SIZE;
export type CommentSort = 1 | 2 | 3;
export interface PostComment {
  id: string;
  author: string;
  avatar: string | null;
  isAuthor: boolean;
  replyTo: string;
  body: string;
  createdAt: number | null;
  likes: number | null;
}
export interface CommentPage {
  total: number;
  items: (PostComment & { replies: PostComment[]; repliesCount: number })[];
}
export interface FeedPage {
  items: Post[];
  total: number | null;
  hasNext: boolean;
}
export interface EffectiveRange {
  startDate: string;
  endDate: string;
  implicit: boolean;
}
export interface RemoteConfig {
  url: string;
  headers: Record<string, string>;
  auth?: "oauth";
}
export const SCYS_MCP_URL = "https://mcp.scys.com/shengcai-web/mcp";
export class ScysError extends Error {
  code: string;
  status: number;
  retryAfterSeconds?: number;
  constructor(
    code: string,
    message: string,
    status = 400,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
export const record = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
export const text = (v: unknown): string => (typeof v === "string" ? v : "");
export function safeUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  try {
    const u = new URL(v);
    return ["https:", "http:"].includes(u.protocol) &&
      !u.username &&
      !u.password
      ? u.href
      : null;
  } catch {
    return null;
  }
}
