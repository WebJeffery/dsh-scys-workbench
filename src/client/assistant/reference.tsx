import { BookOpen } from "lucide-react";
import type { AssistantContext } from "../../assistant/contracts.ts";
export function AssistantReference({
  context,
  loading = false,
  error = "",
  onRetry,
  showStatus = true,
}: {
  context: AssistantContext;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  showStatus?: boolean;
}) {
  if (!context.posts.length && !error) return null;
  const article = context.kind === "article",
    url = article ? context.posts[0]?.url : null;
  const label = article
    ? context.title
    : context.title + " · " + context.posts.length + " 篇";
  return (
    <div className="scys-ai-reference-wrap">
      <div
        className="scys-ai-reference"
        role="group"
        aria-label="引用文章"
        aria-busy={loading}
      >
        <BookOpen size={13} />
        {url ? (
          <a
            className="scys-evidence-title"
            title={label}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {label}
          </a>
        ) : (
          <span className="scys-evidence-title" title={label}>
            {label}
          </span>
        )}
        {showStatus && article && (
          <small>
            {loading
              ? "加载全文…"
              : error
                ? "加载失败"
                : context.completeness === "full"
                  ? "已引用全文"
                  : "等待全文"}
          </small>
        )}
      </div>
      {error && (
        <div className="scys-reference-error" role="alert">
          <span>{error}</span>
          {onRetry && (
            <button type="button" onClick={onRetry}>
              重新加载全文
            </button>
          )}
        </div>
      )}
    </div>
  );
}
