import {
  FavoriteAction,
  FavoriteTabs,
  type FavoriteProps,
} from "./favorites.tsx";
import { Button } from "./ui/picker/controls.tsx";
import { Sparkles } from "lucide-react";
import React from "react";
import { TagFilters } from "./tag-filters.tsx";
import { TagManager } from "./tag-manager.tsx";
import { SelectMenu } from "./ui/select/index.tsx";
import { DatePicker } from "./ui/date-picker/index.tsx";
import type { Post } from "../contracts.ts";
import type { useFeed } from "./use-feed.ts";
import { Icon, Brand } from "./icon.tsx";
import { Avatar, AuthorHeader, LocalFollowList } from "./author.tsx";
import type { Api } from "./api.ts";

type OpenAuthor = (author: Post["author"]) => void;
export function PostMeta({
  post,
  onOpenAuthor,
  action,
}: {
  post: Post;
  onOpenAuthor?: OpenAuthor;
  action?: React.ReactNode;
}) {
  const { author } = post;
  const identity = (
    <>
      <Avatar name={author.name} avatar={author.avatar} />
      <span className="scys-author">{author.name}</span>
    </>
  );
  return (
    <div className="scys-post-meta">
      {author.ref && onOpenAuthor ? (
        <Button
          variant="plain"
          className="scys-author-link"
          aria-label={`查看${author.name}的主页和帖子`}
          title={`查看${author.name}的主页和帖子`}
          onClick={() => onOpenAuthor(author)}
        >
          {identity}
        </Button>
      ) : (
        identity
      )}
      {post.digested && <span className="scys-digested">精华</span>}
      <span className="scys-dot">·</span>
      <time>
        {post.createdAt
          ? new Intl.DateTimeFormat("zh-CN", {
              timeZone: "Asia/Shanghai",
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            }).format(post.createdAt * 1000)
          : "时间未知"}
      </time>
      {action}
    </div>
  );
}
export function PostStats({
  post,
  onAssist,
  api,
  onSaved,
  inFavorites,
}: FavoriteProps & {
  inFavorites?: boolean;
  onAssist?: () => void;
}) {
  return (
    <div className="scys-stats">
      {(
        [
          ["coins", "anchor", "投锚"],
          ["likes", "like", "点赞"],
          ["comments", "comment", "评论"],
        ] as const
      ).map(([key, icon, label]) => (
        <span
          key={key}
          aria-label={`${label} ${post.counts[key] ?? "未知"}`}
          title={label}
        >
          <Icon name={icon} size={20} />
          {post.counts[key] ?? "—"}
        </span>
      ))}
      {inFavorites ? (
        <span
          className="scys-favorite-star"
          data-saved="true"
          title="已收藏"
          aria-label={`已收藏，收藏数 ${post.counts.favorites ?? "未知"}`}
        >
          <Icon name="star" size={20} />
          {post.counts.favorites ?? "—"}
        </span>
      ) : (
        <FavoriteAction api={api} post={post} onSaved={onSaved} />
      )}
      {onAssist && (
        <Button
          variant="ghost"
          className="scys-post-assist"
          type="button"
          aria-label={"引用文章与 AI 讨论：" + (post.title || "帖子")}
          title="引用文章与 AI 讨论"
          onClick={onAssist}
        >
          <Sparkles size={18} />
          <span>AI 助手</span>
        </Button>
      )}
    </div>
  );
}
export function Feed({
  feed,
  api,
  authorHint,
  onLeaveAuthor,
  originIsArticle,
  onOpenAuthor,
  onOpenPost,
  onAssist,
}: {
  feed: ReturnType<typeof useFeed>;
  api: Api;
  authorHint?: Post["author"];
  onLeaveAuthor: () => void;
  originIsArticle: boolean;
  onOpenAuthor: OpenAuthor;
  onOpenPost: (post: Post) => void;
  onAssist?: (post: Post) => void;
}) {
  const { query: q, change, menus, page, loading, error } = feed;
  const favorites = q.source === "favorites";
  const [mode, setMode] = React.useState("compact"),
    [dates, setDates] = React.useState(false),
    [managingTags, setManagingTags] = React.useState(false);
  React.useEffect(() => {
    setDates(!!(q.startDate || q.endDate));
  }, [q.author, favorites]);
  const sheet = React.useRef<HTMLDivElement>(null);
  function goToPage(pageIndex: number) {
    feed.setPage(pageIndex);
    sheet.current?.scrollIntoView({ block: "start" });
  }
  const totalPages =
    page.total === null ? null : Math.max(1, Math.ceil(page.total / 10));
  const current = q.pageIndex ?? 1;
  const dateLabel =
    q.orderBy === "gmt_digested"
      ? "加精日期"
      : q.orderBy === "gmt_win_bid"
        ? "中标日期"
        : "发布日期";
  return (
    <section
      className="scys-feed"
      aria-label="生财帖子列表"
      aria-busy={loading}
    >
      {q.author && (
        <AuthorHeader
          api={api}
          target={q.author}
          follows={feed.localFollows}
          officialPost={page.items[0]?.url}
          hint={authorHint ?? page.items[0]?.author}
          onBack={onLeaveAuthor}
          originIsArticle={originIsArticle}
        />
      )}
      <div ref={sheet} className="scys-sheet">
        {q.author ? (
          <h3 className="scys-profile-posts">
            帖子
            {page.total !== null && (
              <span>{page.total.toLocaleString("zh-CN")}</span>
            )}
          </h3>
        ) : (
          <>
            <nav className="scys-categories" aria-label="内容来源">
              {(
                [
                  ["followed", "关注"],
                  ["all", "全部"],
                  ["favorites", "收藏"],
                ] as const
              ).map(([source, label]) => (
                <Button
                  key={source}
                  variant="plain"
                  className={(q.source ?? "all") === source ? "is-active" : ""}
                  aria-pressed={(q.source ?? "all") === source}
                  onClick={() => feed.selectSource(source)}
                >
                  {label}
                </Button>
              ))}
            </nav>
            {q.source === "followed" && (
              <LocalFollowList follows={feed.localFollows} onOpen={onOpenAuthor} />
            )}
            {!favorites && (
              <TagFilters
                menus={menus}
                preferences={feed.tagPreferences}
                selected={q.tagIds ?? (q.menuId ? [q.menuId] : [])}
                onChange={(tagIds) => change({ tagIds, menuId: undefined })}
                onManage={() => setManagingTags(true)}
                loading={feed.tagsLoading}
                error={feed.tagsError}
                onRetry={feed.reloadTags}
              />
            )}
            {managingTags && (
              <TagManager
                menus={menus}
                preferences={feed.tagPreferences}
                onSave={feed.saveTags}
                onClose={() => setManagingTags(false)}
              />
            )}
          </>
        )}
        <div className="scys-toolbar">
          {favorites ? (
            <FavoriteTabs api={api} feed={feed} />
          ) : (
            <div className="scys-tabs" role="group" aria-label="帖子筛选">
              {(q.author
                ? ([
                    ["all", "全部"],
                    ["digested", "精华"],
                    ["hot", "热门"],
                  ] as const)
                : ([
                    ["hot", "热门"],
                    ["digested", "精华"],
                    ["all", "全部"],
                  ] as const)
              ).map(([value, label]) => (
                <Button
                  variant="plain"
                  key={value}
                  className={q.kind === value ? "is-active" : ""}
                  aria-pressed={q.kind === value}
                  onClick={() => change({ kind: value })}
                >
                  {label}
                </Button>
              ))}
            </div>
          )}
          <div className="scys-filters">
            {favorites ? (
              <span className="scys-recent">最近收藏</span>
            ) : (
              <>
                <Button
                  variant="outline"
                  className={"scys-button" + (dates ? " is-active" : "")}
                  aria-expanded={dates}
                  onClick={() => setDates(!dates)}
                >
                  {dateLabel}
                  {q.startDate || q.endDate ? " · 已选" : ""}
                </Button>
                <SelectMenu
                  aria-label="排序方式"
                  value={q.orderBy ?? "gmt_create"}
                  options={[
                    { value: "gmt_create", label: "最新发布" },
                    { value: "gmt_digested", label: "最新加精" },
                    { value: "gmt_win_bid", label: "最新中标" },
                  ]}
                  onValueChange={(orderBy) =>
                    change({ orderBy: orderBy as typeof q.orderBy })
                  }
                />
              </>
            )}
            <SelectMenu
              aria-label="展示密度"
              value={mode}
              options={[
                { value: "compact", label: "简洁" },
                { value: "normal", label: "常规" },
              ]}
              onValueChange={setMode}
            />
            <Button
              variant="ghost"
              className="scys-icon-button"
              aria-label="刷新列表"
              title="刷新列表"
              disabled={loading || feed.retrySeconds > 0}
              onClick={feed.refresh}
            >
              <Icon name="refresh" />
            </Button>
          </div>
        </div>
        {!favorites && dates && (
          <div className="scys-date-row">
            <span>{dateLabel}</span>
            <DatePicker
              label="开始日期"
              value={q.startDate ?? ""}
              max={q.endDate || undefined}
              onValueChange={(startDate) => change({ startDate })}
            />
            <span>至</span>
            <DatePicker
              label="结束日期"
              value={q.endDate ?? ""}
              min={q.startDate || undefined}
              onValueChange={(endDate) => change({ endDate })}
            />
            <Button
              variant="ghost"
              className="scys-text-button"
              onClick={() => change({ startDate: "", endDate: "" })}
            >
              清除日期
            </Button>
          </div>
        )}
        {page.effectiveRange?.implicit && (
          <p className="scys-range-note">
            当前显示最近 30 天 · {page.effectiveRange.startDate} —{" "}
            {page.effectiveRange.endDate}
          </p>
        )}
        {error && (
          <div className="scys-inline-error" role="alert">
            <span>{error.message}</span>
            <Button
              variant="outline"
              className="scys-button"
              disabled={loading || feed.retrySeconds > 0}
              onClick={feed.refresh}
            >
              {feed.retrySeconds ? `${feed.retrySeconds} 秒后重试` : "重试"}
            </Button>
          </div>
        )}
        {loading && !page.items.length ? (
          <div className="scys-skeleton" aria-label="正在加载帖子">
            {[0, 1, 2].map((i) => (
              <div key={i}>
                <span />
                <p />
                <p />
              </div>
            ))}
          </div>
        ) : !loading && !error && !page.items.length ? (
          <div className="scys-empty">
            <Brand size={48} />
            <h2>
              {favorites && !q.keyword
                ? q.folderId
                  ? "这个收藏夹暂无帖子"
                  : "还没有收藏帖子"
                : "没有找到相关内容"}
            </h2>
            <p>
              {favorites
                ? q.keyword
                  ? "试试其他关键词，或查看全部收藏。"
                  : "点击帖子下方的星标，即可收藏到这里。"
                : q.author
                  ? "可调整关键词、帖子类型或日期范围。"
                  : "试试其他关键词，或调整分类与日期范围。"}
            </p>
            {(!favorites || q.keyword || q.folderId) && (
              <Button
                variant="outline"
                className="scys-button"
                onClick={feed.clear}
              >
                {favorites ? "查看全部收藏" : "清除筛选"}
              </Button>
            )}
          </div>
        ) : (
          <div
            className={"scys-posts " + (mode === "compact" ? "is-compact" : "")}
          >
            {page.items.map((post) => (
              <article
                className="scys-post"
                key={post.entityType + post.entityId}
              >
                <PostMeta
                  post={post}
                  onOpenAuthor={q.author ? undefined : onOpenAuthor}
                  action={
                    favorites && (
                      <FavoriteAction
                        api={api}
                        post={post}
                        onSaved={feed.favoriteSaved}
                        placement="transfer"
                      />
                    )
                  }
                />
                <div className="scys-post-body">
                  <div className="scys-post-text">
                    <Button
                      variant="plain"
                      className="scys-post-title"
                      onClick={() => onOpenPost(post)}
                    >
                      {post.title || post.body.slice(0, 60) || "查看帖子"}
                    </Button>
                    <p className="scys-excerpt">{post.body}</p>
                    <div className="scys-post-footer">
                      <PostStats
                        api={api}
                        inFavorites={favorites}
                        onSaved={feed.favoriteSaved}
                        post={post}
                        onAssist={onAssist ? () => onAssist(post) : undefined}
                      />
                      <div className="scys-tags">
                        {post.tags.map((tag) =>
                          q.author || favorites ? (
                            <span key={tag.id}>{tag.name}</span>
                          ) : (
                            <Button
                              variant="plain"
                              key={tag.id}
                              disabled={feed.tagsLoading || !!feed.tagsError}
                              onClick={() => feed.choosePostTag(tag)}
                            >
                              {tag.name}
                            </Button>
                          ),
                        )}
                      </div>
                    </div>
                  </div>
                  {post.images[0] && (
                    <Button
                      variant="plain"
                      className="scys-thumbnail"
                      title="查看帖子图片及详情"
                      aria-label="查看帖子图片及详情"
                      onClick={() => onOpenPost(post)}
                    >
                      <img
                        src={post.images[0]}
                        alt="帖子配图"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
        <footer className="scys-pagination">
          <span>
            {page.total === null
              ? "每页 10 条"
              : `共 ${page.total.toLocaleString("zh-CN")} 条`}
          </span>
          <Button
            variant="ghost"
            className="scys-icon-button"
            title="上一页"
            aria-label="上一页"
            disabled={loading || current <= 1 || feed.retrySeconds > 0}
            onClick={() => goToPage(current - 1)}
          >
            <Icon name="arrow" />
          </Button>
          {Array.from(
            { length: totalPages === null ? 1 : Math.min(5, totalPages) },
            (_, i) =>
              totalPages === null
                ? current
                : Math.min(
                    Math.max(1, current - 2),
                    Math.max(1, totalPages - 4),
                  ) + i,
          ).map((n) => (
            <Button
              variant="plain"
              key={n}
              className={
                "scys-page-number" + (current === n ? " is-active" : "")
              }
              aria-label={`第 ${n} 页`}
              aria-current={current === n ? "page" : undefined}
              disabled={loading || feed.retrySeconds > 0}
              onClick={() => goToPage(n)}
            >
              {n}
            </Button>
          ))}
          {totalPages !== null && totalPages > 5 && (
            <span className="scys-last-page">… {totalPages}</span>
          )}
          <Button
            variant="ghost"
            className="scys-icon-button"
            title="下一页"
            aria-label="下一页"
            disabled={
              loading ||
              feed.retrySeconds > 0 ||
              (totalPages !== null ? current >= totalPages : !page.hasNext)
            }
            onClick={() => goToPage(current + 1)}
          >
            <Icon name="next" />
          </Button>
        </footer>
      </div>
    </section>
  );
}
