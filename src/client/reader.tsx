import { Button } from "./ui/picker/controls.tsx";
import { StreamingMarkdown } from "./ui/StreamingMarkdown.tsx";
import React from "react";
import { ArrowUp, MessageSquare, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "./api.ts";
import type { Api } from "./api.ts";
import type { Post } from "../contracts.ts";
import type { PostRef } from "./browsing-state.ts";
import { safeUrl } from "../contracts.ts";
import { asFavorited, FavoriteAction } from "./favorites.tsx";
import { PostMeta, PostStats } from "./feed.tsx";
import { placeArticleImages } from "./article-images.ts";
import { ReaderImage } from "./reader-image.tsx";
import { parseFeishuDocument } from "./feishu-document.tsx";
import { PostComments } from "./post-comments.tsx";
import { Icon } from "./icon.tsx";
import { jumpToReaderTarget, ReaderOutline, useReaderOutline } from "./reader-outline.tsx";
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
      <ReaderImage src={url} alt={alt ?? ""} title={title} />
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
  viewport,
  onBack,
  onOpenAuthor,
  inAuthor,
  onFavoriteSaved,
  onAssist,
  onDetail,
}: {
  api: Api;
  post: Post | PostRef;
  viewport: React.RefObject<HTMLDivElement | null>;
  onBack: () => void;
  onOpenAuthor: (author: Post["author"]) => void;
  inAuthor: boolean;
  onFavoriteSaved: (post: Post) => void;
  onAssist?: (post: Post) => void;
  onDetail?: (post: Post) => void;
}) {
  const [detail, setDetail] = React.useState<Post | null>(null),
    [saved, setSaved] = React.useState(false),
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
  const [document, setDocument] = React.useState<{ source: string; xml: string } | null>(null);
  React.useEffect(() => {
    if (!detail?.documentUrl) return;
    const controller = new AbortController();
    const source = detail.documentUrl;
    api.document(detail, controller.signal)
      .then(({ xml }) => {
        if (xml && !controller.signal.aborted) setDocument({ source, xml });
      })
      .catch(() => {
        // The MCP body remains available when the Feishu account cannot read the document.
      });
    return () => controller.abort();
  }, [api, detail]);
  const article = React.useMemo(() => {
    if (!detail) return null;
    const plain = placeArticleImages(detail.body, detail.images);
    const rich = document && document.source === detail.documentUrl
      ? parseFeishuDocument(document.xml, detail.images)
      : null;
    // A newer or incomplete Feishu document may no longer match the post snapshot.
    if (rich && rich.attachments.length <= plain.attachments.length)
      return { body: <div className="scys-reader-body scys-feishu-document">{rich.content}</div>, attachments: rich.attachments };
    return { body: <Body text={plain.markdown} />, attachments: plain.attachments };
  }, [detail, document]);
  const source = detail ?? ("title" in post ? post : null);
  const item = source && saved ? asFavorited(source) : source;
  function favoriteSaved(value: Post) {
    setSaved(true);
    onFavoriteSaved(value);
  }
  const body = React.useRef<HTMLDivElement>(null);
  const comments = React.useRef<HTMLDivElement>(null);
  const { chapters, active } = useReaderOutline(body, viewport, article?.body);
  function jump(target: HTMLElement | null) {
    if (target && viewport.current) jumpToReaderTarget(viewport.current, target);
  }
  return (
    <section className="scys-reader">
      <div className="scys-reader-nav">
        <Button variant="ghost" className="scys-text-button" onClick={onBack}>
          <Icon name="arrow" />
          {inAuthor ? "返回作者帖子" : "返回列表"}
        </Button>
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
      <div className={"scys-reader-layout" + (chapters.length ? " has-outline" : "")}>
        {chapters.length > 0 && (
          <ReaderOutline chapters={chapters} active={active} onJump={jump} />
        )}
        <div className="scys-reader-tools" role="group" aria-label="阅读快捷操作">
          <Button variant="ghost" type="button" onClick={() => jump(comments.current)}>
            <MessageSquare size={17} aria-hidden="true" />
            <span>评论</span>
          </Button>
          {item && (
            <FavoriteAction placement="sidebar" api={api} post={item} onSaved={favoriteSaved} />
          )}
          {item && onAssist && (
            <Button variant="ghost" type="button" onClick={() => onAssist(item)}>
              <Sparkles size={17} aria-hidden="true" />
              <span>问 AI</span>
            </Button>
          )}
          <Button variant="ghost"
            type="button"
            onClick={() => viewport.current?.scrollTo({ top: 0 })}
          >
            <ArrowUp size={17} aria-hidden="true" />
            <span>顶部</span>
          </Button>
        </div>
        <div className="scys-reader-sheet">
          <article>
            {item && <PostMeta post={item} onOpenAuthor={onOpenAuthor} />}
            <h1>{item?.title || "帖子详情"}</h1>
            <div ref={body}>
              {error ? (
                <div className="scys-inline-error" role="alert">
                  {error}
                  <Button variant="outline"
                    className="scys-button"
                    disabled={retrySeconds > 0}
                    onClick={() => setRevision((n) => n + 1)}
                  >
                    {retrySeconds ? `${retrySeconds} 秒后重试` : "重试"}
                  </Button>
                </div>
              ) : !detail ? (
                <p className="scys-note">正在加载完整内容…</p>
              ) : (
                <>
                  {article?.body}
                  {article?.attachments.map((url, i) => (
                    <ReaderImage key={url + i} src={url} alt={"帖子配图 " + (i + 1)} />
                  ))}
                </>
              )}
            </div>
            {item && (
              <div className="scys-reader-footer">
                <div className="scys-tags">
                  {item.tags.map((tag) => (
                    <span key={tag.id}>{tag.name}</span>
                  ))}
                </div>
                <PostStats api={api} post={item} onSaved={favoriteSaved} />
              </div>
            )}
          </article>
          <div className="scys-reader-comments" ref={comments}>
            <PostComments api={api} post={post} key={post.entityType + ":" + post.entityId} />
          </div>
        </div>
      </div>
    </section>
  );
}
