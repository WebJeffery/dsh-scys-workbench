import { normalizeMarkdownEmphasis } from "./normalizeMarkdownEmphasis";
import React, { memo, useMemo } from "react";
import ReactMarkdown, {
  type Components,
  type UrlTransform,
} from "react-markdown";
import { SAFE_REMARK_PLUGINS } from "./markdownRemarkPlugins.ts";

const CODE_FENCE_PATTERN = /(^|\n)```/g;

const hasUnclosedCodeFence = (content: string): boolean => {
  const count = content.match(CODE_FENCE_PATTERN)?.length ?? 0;
  return count % 2 === 1;
};

const normalizeStreamingMarkdown = (
  content: string,
  isStreaming?: boolean,
): string => {
  const text = normalizeMarkdownEmphasis(String(content || ""));
  if (!isStreaming || !text) return text;
  if (!hasUnclosedCodeFence(text)) return text;
  return `${text}\n\`\`\``;
};

interface StreamingMarkdownProps {
  content: string;
  isStreaming?: boolean;
  components: Components;
  urlTransform?: UrlTransform;
  className?: string;
}

export const StreamingMarkdown = memo(
  ({
    content,
    isStreaming,
    components,
    urlTransform,
    className,
  }: StreamingMarkdownProps) => {
    const normalizedContent = useMemo(
      () => normalizeStreamingMarkdown(content, isStreaming),
      [content, isStreaming],
    );

    return (
      <div className={className}>
        <ReactMarkdown
          remarkPlugins={SAFE_REMARK_PLUGINS}
          components={components}
          urlTransform={urlTransform}
        >
          {normalizedContent}
        </ReactMarkdown>
      </div>
    );
  },
);

StreamingMarkdown.displayName = "StreamingMarkdown";
