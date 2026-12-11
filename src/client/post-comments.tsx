import React from "react";
import { MessageCircle, ThumbsUp } from "lucide-react";
import { TOPIC_COMMENT_MAX_PAGES, TOPIC_COMMENT_PAGE_SIZE } from "../contracts.ts";
import type { CommentPage, CommentSort, PostComment } from "../contracts.ts";
import type { Api } from "./api.ts";
import type { PostRef } from "./browsing-state.ts";
import { SelectMenu } from "./ui/select/index.tsx";

const commentDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const sortOptions = [
  { value: 1, label: "智能排序" },
  { value: 2, label: "最新发布" },
  { value: 3, label: "最早发布" },
] as const;

function Comment({ item, actions }: { item: PostComment; actions?: React.ReactNode }) {
  return (
    <>
      <p className="scys-comment-line">
        <strong className="scys-comment-author">{item.author}</strong>
        {item.isAuthor && <span className="scys-comment-author-mark">作者</span>}
        {item.replyTo && <> 回复 <span className="scys-comment-author">{item.replyTo}</span></>}
        {item.body && <>：<span className="scys-comment-body">{item.body}</span></>}
      </p>
      <div className="scys-comment-meta">
        {item.createdAt !== null && <time>{commentDate.format(item.createdAt * 1000)}</time>}
        {(item.likes !== null || actions) && (
          <div className="scys-comment-actions">
            {item.likes !== null && (
              <span className="scys-comment-likes" aria-label={`${item.likes} 个赞`}>
                <ThumbsUp size={15} aria-hidden="true" />
                {item.likes > 0 && item.likes}
              </span>
            )}
            {actions}
          </div>
        )}
      </div>
    </>
  );
}

type CommentThreadItem = CommentPage["items"][number];
function CommentThread({ item }: { item: CommentThreadItem }) {
  const [expanded, setExpanded] = React.useState(true);
  const id = React.useId();
  return (
    <li className="scys-comment">
      <span className="scys-comment-avatar" aria-hidden="true">
        {item.author.slice(0, 1)}
        {item.avatar && (
          <img src={item.avatar} alt="" loading="lazy" referrerPolicy="no-referrer"
            onError={(event) => { event.currentTarget.hidden = true; }} />
        )}
      </span>
      <div className="scys-comment-content">
        <Comment item={item} actions={item.replies.length > 0 && (
          <button
            type="button"
            className="scys-comment-toggle"
            aria-label={expanded ? "收起回复" : "展开回复"}
            aria-expanded={expanded}
            aria-controls={id}
            onClick={() => setExpanded(!expanded)}
          >
            <MessageCircle size={16} aria-hidden="true" />
            {item.repliesCount || item.replies.length}
          </button>
        )} />
        {item.replies.length > 0 && (
          <ul hidden={!expanded} id={id} className="scys-comment-replies" aria-label={item.author + "的评论回复"}>
            {item.replies.map((reply) => (
              <li key={reply.id}><Comment item={reply} /></li>
            ))}
          </ul>
        )}
        {expanded && item.repliesCount > item.replies.length && (
          <p className="scys-note">更多回复可查看原帖。</p>
        )}
      </div>
    </li>
  );
}

function CommentList({ api, post, sort, onTotal }: {
  api: Api;
  post: PostRef;
  sort: CommentSort;
  onTotal(total: number): void;
}) {
  const [page, setPage] = React.useState(1);
  const [retry, setRetry] = React.useState(0);
  const [data, setData] = React.useState<CommentPage | null>(null);
  const [settledPage, setSettledPage] = React.useState(0);
  const [error, setError] = React.useState("");
  const loading = !error && settledPage !== page;
  const more = data !== null && page < TOPIC_COMMENT_MAX_PAGES &&
    page * TOPIC_COMMENT_PAGE_SIZE < data.total;

  React.useEffect(() => {
    const controller = new AbortController();
    api.comments(post, page, sort, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        if (page === 1) onTotal(next.total);
        setData((previous) => {
          if (!previous || page === 1) return next;
          const items = new Map(previous.items.map((item) => [item.id, item]));
          next.items.forEach((item) => items.set(item.id, item));
          return { total: previous.total, items: [...items.values()] };
        });
        setSettledPage(page);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : "暂时无法加载评论");
      });
    return () => controller.abort();
  }, [api, post, page, retry, sort, onTotal]);

  return (
    <div aria-busy={loading}>
      {!!data?.items.length && (
        <ul className="scys-comment-list">
          {data.items.map((item) => <CommentThread item={item} key={item.id} />)}
        </ul>
      )}
      {error ? (
        <div className="scys-inline-error" role="alert">
          {error}
          <button className="scys-button" type="button" onClick={() => {
            setError("");
            setRetry((previous) => previous + 1);
          }}>重试评论</button>
        </div>
      ) : (
        <div className="scys-comment-end">
          {loading ? (
            <p role="status">正在加载评论…</p>
          ) : more ? (
            <button className="scys-button" type="button" onClick={() => setPage(page + 1)}>
              加载更多评论
            </button>
          ) : (
            <p>{data?.items.length ? "没有更多评论了" : "暂无评论"}</p>
          )}
        </div>
      )}
    </div>
  );
}

export function PostComments({ api, post }: { api: Api; post: PostRef }) {
  const [sort, setSort] = React.useState<CommentSort>(1);
  const [total, setTotal] = React.useState<number>();
  return (
    <section className="scys-comments" aria-label="帖子评论">
      <div className="scys-comment-header">
        <h2>全部评论{total !== undefined && <span>（{total}）</span>}</h2>
        <SelectMenu
          aria-label="评论排序"
          className="scys-comment-sort"
          align="end"
          options={sortOptions}
          value={sort}
          onValueChange={(value) => {
            const selected = sortOptions.find((item) => String(item.value) === value);
            if (selected) setSort(selected.value);
          }}
        />
      </div>
      <CommentList api={api} post={post} sort={sort} onTotal={setTotal} key={sort} />
    </section>
  );
}
