import { StreamingMarkdown } from "./ui/StreamingMarkdown.tsx";
import React from "react";
import { toast } from "sonner";
import { ApiError } from "./api.ts";
import type { Api } from "./api.ts";
import type { Post } from "../contracts.ts";
import type { PostRef } from "./browsing-state.ts";
import { safeUrl } from "../contracts.ts";
import { PostMeta, PostStats } from "./feed.tsx";
import { Icon } from "./icon.tsx";
export const markdownComponents = {
  a: ({ href, children, title }: React.ComponentProps<"a">) => {
    const url = safeUrl(href);
    return url ? (
      <a href={url} title={title} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    );
  },
  img: ({ src, alt, title }: React.ComponentProps<"img">) => {
    const url = safeUrl(src);
    return url ? (
      <img
        className="scys-reader-image"
        src={url}
        alt={alt ?? ""}
        title={title}
        loading="lazy"
        referrerPolicy="no-referrer"
      />
    ) : (
      <span>{alt}</span>
    );
  },
  table: ({ children }: React.ComponentProps<"table">) => (
    <div className="scys-markdown-table">
      <table>{children}</table>
    </div>
  ),
};
export const markdownUrl = (value: string) => safeUrl(value) ?? "";
function Body({ text }: { text: string }) {
  return (
    <StreamingMarkdown
      className="scys-reader-body"
      content={text}
      components={markdownComponents}
      urlTransform={markdownUrl}
    />
  );
}

export function Reader({
  api,
  post,
  onBack,
  onAssist,
  onDetail,
}: {
  api: Api;
  post: Post | PostRef;
  onBack: () => void;
  onAssist?: (post: Post) => void;
  onDetail?: (post: Post) => void;
}) {
  const [detail, setDetail] = React.useState<Post | null>(null),
    [error, setError] = React.useState(""),
    [revision, setRevision] = React.useState(0),
    [retryAt, setRetryAt] = React.useState(0),
    [clock, setClock] = React.useState(Date.now());
  React.useEffect(() => {
    if (!retryAt) return;
    const timer = setInterval(() => setClock(Date.now()), 250);
    return () => clearInterval(timer);
  }, [retryAt]);
  const retrySeconds = Math.max(0, Math.ceil((retryAt - clock) / 1000));
  React.useEffect(() => {
    const controller = new AbortController();
    setDetail(null);
    setError("");
    setRetryAt(0);
    api
      .detail(post, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) {
          setDetail(value);
          onDetail?.(value);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e.message);
          if (e instanceof ApiError && e.retryAfterSeconds !== undefined) {
            setClock(Date.now());
            setRetryAt(Date.now() + e.retryAfterSeconds * 1000);
          }
          toast.error(e.message);
        }
      });
    return () => controller.abort();
  }, [api, post, revision]);
  const item = detail ?? ("title" in post ? post : null);
  return (
    <section className="scys-reader">
      <div className="scys-reader-nav">
        <button className="scys-text-button" onClick={onBack}>
          <Icon name="arrow" />
          返回列表
        </button>
        {item?.url && (
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="scys-text-button"
          >
            <Icon name="link" />
            查看原文 ↗
          </a>
        )}
      </div>
      <article>
        {item && <PostMeta post={item} />}
        <h1>{item?.title || "帖子详情"}</h1>
        {error ? (
          <div className="scys-inline-error" role="alert">
            {error}
            <button
              className="scys-button"
              disabled={retrySeconds > 0}
              onClick={() => setRevision((n) => n + 1)}
            >
              {retrySeconds ? `${retrySeconds} 秒后重试` : "重试"}
            </button>
          </div>
        ) : !detail ? (
          <p className="scys-note">正在加载完整内容…</p>
        ) : (
          <>
            <Body text={detail.body} />
            {detail.images.map((url, i) => (
              <img
                className="scys-reader-image"
                key={url}
                src={url}
                alt={`帖子配图 ${i + 1}`}
                referrerPolicy="no-referrer"
              />
            ))}
          </>
        )}
        {item && (
          <div className="scys-reader-footer">
            <PostStats
              post={item}
              onAssist={onAssist ? () => onAssist(item) : undefined}
            />
            <div className="scys-tags">
              {item.tags.map((tag) => (
                <span key={tag.id}>{tag.name}</span>
              ))}
            </div>
          </div>
        )}
      </article>
    </section>
  );
}
