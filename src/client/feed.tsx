import { Sparkles } from "lucide-react";
import React from "react";
import { TagFilters } from "./tag-filters.tsx";
import { TagManager } from "./tag-manager.tsx";
import { SelectMenu } from "./ui/select/index.tsx";
import { DatePicker } from "./ui/date-picker/index.tsx";
import type { Post } from "../contracts.ts";
import type { useFeed } from "./use-feed.ts";
import { Icon, Brand } from "./icon.tsx";
export function PostMeta({ post }: { post: Post }) {
  return (
    <div className="scys-post-meta">
      {post.author.avatar ? (
        <img
          src={post.author.avatar}
          alt=""
          className="scys-avatar"
          referrerPolicy="no-referrer"
          onError={(e) => {
            e.currentTarget.style.visibility = "hidden";
          }}
        />
      ) : (
        <span className="scys-avatar scys-avatar-fallback">
          {post.author.name.slice(0, 1)}
        </span>
      )}
      <span className="scys-author">{post.author.name}</span>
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
    </div>
  );
}
export function PostStats({
  post,
  onAssist,
}: {
  post: Post;
  onAssist?: () => void;
}) {
  return (
    <div className="scys-stats">
      {(
        [
          ["coins", "anchor", "投锚"],
          ["likes", "like", "点赞"],
          ["comments", "comment", "评论"],
          ["favorites", "star", "收藏"],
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
      {onAssist && (
        <button
          className="scys-post-assist"
          type="button"
          aria-label={"引用文章与 AI 讨论：" + (post.title || "帖子")}
          title="引用文章与 AI 讨论"
          onClick={onAssist}
        >
          <Sparkles size={18} />
          <span>AI 助手</span>
        </button>
      )}
    </div>
  );
}
export function Feed({
  feed,
  onOpenPost,
  onAssist,
}: {
  feed: ReturnType<typeof useFeed>;
  onOpenPost: (post: Post) => void;
  onAssist?: (post: Post) => void;
}) {
  const { query: q, change, menus, page, loading, error } = feed;
  const [mode, setMode] = React.useState("compact"),
    [dates, setDates] = React.useState(false),
    [managingTags, setManagingTags] = React.useState(false);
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
      <div className="scys-sheet">
        <nav className="scys-categories" aria-label="内容来源">
          <button
            className={q.source === "followed" ? "is-active" : ""}
            onClick={() => change({ source: "followed" })}
          >
            关注
          </button>
          <button
            className={q.source !== "followed" ? "is-active" : ""}
            onClick={() => change({ source: "all" })}
          >
            全部
          </button>
        </nav>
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
        {managingTags && (
          <TagManager
            menus={menus}
            preferences={feed.tagPreferences}
            onSave={feed.saveTags}
            onClose={() => setManagingTags(false)}
          />
        )}
        <div className="scys-toolbar">
          <div className="scys-tabs" role="group" aria-label="帖子筛选">
            {(
              [
                ["hot", "热门"],
                ["digested", "精华"],
                ["all", "全部"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                className={q.kind === value ? "is-active" : ""}
                aria-pressed={q.kind === value}
                onClick={() => change({ kind: value })}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="scys-filters">
            <button
              className={"scys-button" + (dates ? " is-active" : "")}
              aria-expanded={dates}
              onClick={() => setDates(!dates)}
            >
              {dateLabel}
              {q.startDate || q.endDate ? " · 已选" : ""}
            </button>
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
            <SelectMenu
              aria-label="展示密度"
              value={mode}
              options={[
                { value: "compact", label: "简洁" },
                { value: "normal", label: "常规" },
              ]}
              onValueChange={setMode}
            />
            <button
              className="scys-icon-button"
              aria-label="刷新列表"
              title="刷新列表"
              disabled={loading || feed.retrySeconds > 0}
              onClick={feed.refresh}
            >
              <Icon name="refresh" />
            </button>
          </div>
        </div>
        {dates && (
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
            <button
              className="scys-text-button"
              onClick={() => change({ startDate: "", endDate: "" })}
            >
              清除日期
            </button>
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
            <button
              className="scys-button"
              disabled={loading || feed.retrySeconds > 0}
              onClick={feed.refresh}
            >
              {feed.retrySeconds ? `${feed.retrySeconds} 秒后重试` : "重试"}
            </button>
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
            <h2>没有找到相关内容</h2>
            <p>试试其他关键词，或调整分类与日期范围。</p>
            <button className="scys-button" onClick={feed.clear}>
              清除筛选
            </button>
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
                <PostMeta post={post} />
                <div className="scys-post-body">
                  <div className="scys-post-text">
                    <button
                      className="scys-post-title"
                      onClick={() => onOpenPost(post)}
                    >
                      {post.title || post.body.slice(0, 60) || "查看帖子"}
                    </button>
                    <p className="scys-excerpt">{post.body}</p>
                    <div className="scys-post-footer">
                      <PostStats
                        post={post}
                        onAssist={onAssist ? () => onAssist(post) : undefined}
                      />
                      <div className="scys-tags">
                        {post.tags.map((tag) => (
                          <button
                            key={tag.id}
                            disabled={feed.tagsLoading || !!feed.tagsError}
                            onClick={() => feed.choosePostTag(tag)}
                          >
                            {tag.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  {post.images[0] && (
                    <button
                      className="scys-thumbnail"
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
                    </button>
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
          <button
            className="scys-icon-button"
            aria-label="上一页"
            disabled={loading || current <= 1 || feed.retrySeconds > 0}
            onClick={() => feed.setPage(current - 1)}
          >
            <Icon name="arrow" />
          </button>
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
            <button
              key={n}
              className={
                "scys-page-number" + (current === n ? " is-active" : "")
              }
              aria-label={`第 ${n} 页`}
              aria-current={current === n ? "page" : undefined}
              disabled={loading || feed.retrySeconds > 0}
              onClick={() => feed.setPage(n)}
            >
              {n}
            </button>
          ))}
          {totalPages !== null && totalPages > 5 && (
            <span className="scys-last-page">… {totalPages}</span>
          )}
          <button
            className="scys-icon-button"
            aria-label="下一页"
            disabled={
              loading ||
              feed.retrySeconds > 0 ||
              (totalPages !== null ? current >= totalPages : !page.hasNext)
            }
            onClick={() => feed.setPage(current + 1)}
          >
            <Icon name="next" />
          </button>
        </footer>
      </div>
    </section>
  );
}
