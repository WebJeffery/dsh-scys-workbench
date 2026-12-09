import { AssistantReference } from "./reference.tsx";
import { useEffect, useRef, useState } from "react";
import { AssistantPanel } from "../shared/assistant/AssistantPanel.tsx";
import { CreativeModelPicker } from "../shared/model-picker/CreativeModelPicker.tsx";
import { StreamingMarkdown } from "../ui/StreamingMarkdown.tsx";
import { Sparkles, Send, Square, ArrowUpRight } from "lucide-react";
import { SelectMenu } from "../ui/select/index.tsx";
import { toast } from "sonner";
import { AssistantHistory } from "./history.tsx";
import type { AssistantController } from "./use-assistant.ts";
import { markdownComponents, markdownUrl } from "../reader.tsx";
export function ScysAssistantPanel({
  controller: c,
  onConfigure,
}: {
  controller: AssistantController;
  onConfigure?: () => void;
}) {
  const scroll = useRef<HTMLDivElement>(null),
    input = useRef<HTMLTextAreaElement>(null),
    follow = useRef(true),
    [scene, setScene] = useState("discussion");
  const selected = c.models.find(
    (row) =>
      row.provider === c.preferences.model?.provider &&
      row.id === c.preferences.model?.model,
  );
  const blocked =
    c.historyOpen ||
    !!c.viewError ||
    !c.ready ||
    !c.models.length ||
    (c.referenceAttached &&
      (c.referenceLoading ||
        !!c.referenceError ||
        (c.context.kind === "article" && c.context.completeness !== "full")));
  useEffect(() => {
    const node = scroll.current;
    if (node && follow.current) node.scrollTop = node.scrollHeight;
  }, [c.live, c.pending, c.conversation.turns.length]);
  const questions =
    c.context.kind === "article"
      ? [
          "总结这篇文章的核心观点，并标明原文依据。",
          "提炼这篇文章可以立即实践的方法与步骤。",
        ]
      : [
          "根据当前列表，找出值得深入阅读的文章并说明原因。",
          "从当前内容中提炼适合继续讨论的选题方向。",
        ];
  const suggest = (question: string) => {
    c.setDraft(question);
    input.current?.focus();
  };
  const markdown = (content: string) => (
    <StreamingMarkdown
      className="scys-ai-markdown scys-reader-body"
      content={content}
      components={markdownComponents}
      urlTransform={markdownUrl}
    />
  );
  return (
    <AssistantPanel
      className="scys-assistant"
      title="AI 助手"
      subtitle="围绕生财经验，找到自己的实践方向"
      label="生财 AI 助手"
      busy={c.busy}
      maximized={c.maximized}
      onNew={() => void c.newConversation()}
      onHistory={() => void c.showHistory()}
      onClose={c.close}
      onToggleMaximized={() => c.setMaximized((v) => !v)}
      messagesRef={scroll}
      onScroll={() => {
        const node = scroll.current;
        if (node)
          follow.current =
            node.scrollHeight - node.scrollTop - node.clientHeight < 60;
      }}
      context={null}
      messages={
        c.historyOpen ? (
          <AssistantHistory controller={c} />
        ) : (
          <>
            {!c.messages.length && (
              <div className="scys-ai-empty">
                <span>
                  <Sparkles size={27} />
                </span>
                <h3>把经验，变成你的行动</h3>
                <p>
                  {c.context.kind === "article"
                    ? "已关联当前文章，可以总结、提炼方法，或继续追问。"
                    : "从当前列表发现值得深入阅读与实践的方向。"}
                </p>
                <div>
                  {questions.map((question, i) => (
                    <button
                      type="button"
                      key={question}
                      onClick={() => suggest(question)}
                    >
                      {i === 0
                        ? c.context.kind === "article"
                          ? "总结文章"
                          : "发现阅读方向"
                        : c.context.kind === "article"
                          ? "提炼可执行方法"
                          : "讨论选题方向"}
                      <ArrowUpRight size={15} />
                    </button>
                  ))}
                </div>
              </div>
            )}
            {c.messages.map((row) => (
              <div
                className="scys-ai-turn"
                key={row.id}
                data-status={row.status}
              >
                <article data-role="user">
                  <small>你</small>
                  <div className="scys-user-message">
                    <AssistantReference
                      context={row.context}
                      showStatus={false}
                    />
                    <p>{row.question}</p>
                  </div>
                </article>
                <article data-role="assistant">
                  <small>AI 助手</small>
                  {row.answer ? (
                    markdown(row.answer)
                  ) : row.status === "generating" ? (
                    <p role="status">正在结合文章与最近对话思考…</p>
                  ) : null}
                  {row.status === "complete" && (
                    <button
                      className="scys-ai-copy"
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(row.answer)
                          .then(() => toast.success("已复制回复"))
                          .catch(() => toast.error("复制失败，请手动选择内容"))
                      }
                    >
                      复制回复
                    </button>
                  )}
                  {row.continuing && (
                    <small className="scys-ai-continuing" role="status">
                      正在接着生成…
                    </small>
                  )}
                  {row.error && (
                    <div
                      className="scys-ai-message-error"
                      role={row.status === "failed" ? "alert" : "status"}
                    >
                      <span>{row.error}</span>
                      <button
                        type="button"
                        disabled={c.busy || !c.ready || !c.models.length}
                        onClick={() => {
                          follow.current = true;
                          void c.retry(row.id);
                        }}
                      >
                        {row.errorCode === "MODEL_OUTPUT_LIMIT" && row.answer
                          ? "继续生成"
                          : "重试"}
                      </button>
                    </div>
                  )}
                </article>
              </div>
            ))}
          </>
        )
      }
      composer={
        <>
          {c.viewError && (
            <p className="scys-ai-error" role="status">
              {c.viewError}
            </p>
          )}
          {!c.ready && (
            <div
              className="scys-ai-error"
              role={c.loadError ? "alert" : "status"}
            >
              {c.loadError || "正在读取模型配置…"}
              {c.loadError && <button onClick={c.reload}>重试加载</button>}
            </div>
          )}
          {c.ready && !c.models.length && (
            <p role="status">
              请先
              <button
                onClick={
                  onConfigure ??
                  (() => toast.info("请在宿主模型设置中配置供应商"))
                }
              >
                配置模型
              </button>
              ，再开始讨论。
            </p>
          )}
          <div className="scys-ai-toolbar">
            <SelectMenu
              aria-label="助手讨论方式"
              value={scene}
              disabled={c.busy}
              options={[
                { value: "discussion", label: "文章讨论" },
                { value: "topics", label: "选题方向" },
                { value: "creation", label: "写作思路" },
              ]}
              onValueChange={(value) => {
                setScene(value);
                suggest(
                  value === "topics"
                    ? "根据引用内容，给出适合创作的选题及选择理由。"
                    : value === "creation"
                      ? "根据引用文章与我的讨论，拟一份有依据的写作提纲。"
                      : questions[0],
                );
              }}
            />
            <button onClick={() => suggest(questions[0])}>总结</button>
            <button onClick={() => suggest(questions[1])}>提炼方法</button>
          </div>
          <form
            className="scys-ai-composer"
            onSubmit={(event) => {
              event.preventDefault();
              follow.current = true;
              void c.send();
            }}
          >
            {c.referenceAttached && (
              <AssistantReference
                context={c.context}
                loading={c.referenceLoading}
                error={c.referenceError}
                onRetry={() => void c.retryReference()}
              />
            )}
            <textarea
              ref={input}
              aria-label="生财助手输入"
              value={c.draft}
              disabled={c.busy || c.historyOpen}
              placeholder="聊聊你的想法，或让 AI 帮你总结文章、提炼方法…"
              onChange={(event) => c.setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  (event.metaKey || event.ctrlKey) &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  if (!blocked) {
                    follow.current = true;
                    void c.send();
                  }
                }
              }}
            />
            <footer>
              <CreativeModelPicker
                models={c.models}
                selected={selected}
                disabled={c.busy || !c.ready}
                effort={c.preferences.effort}
                onEffort={(effort) => void c.savePreferences({ effort })}
                onSelect={(model) => {
                  if (model === selected || (!model && !c.preferences.model))
                    return;
                  void c.savePreferences({
                    model: model
                      ? { provider: model.provider, model: model.id }
                      : null,
                    effort: null,
                  });
                }}
                onConfigure={onConfigure}
                onEmpty={() => toast.info("请在宿主模型设置中配置供应商")}
              />
              {c.busy ? (
                <button
                  key="stop"
                  className="scys-ai-send"
                  type="button"
                  aria-label="停止生成"
                  onClick={(event) => {
                    event.preventDefault();
                    void c.stop();
                  }}
                >
                  <Square size={13} />
                  停止
                </button>
              ) : (
                <button
                  key="send"
                  className="scys-ai-send"
                  type="submit"
                  aria-label="发送"
                  disabled={blocked || !c.draft.trim()}
                >
                  <Send size={14} />
                  发送
                </button>
              )}
            </footer>
          </form>
          <div className="scys-ai-footnote">
            <span>
              {c.usage
                ? `已关联 ${c.usage.includedTurns} 轮对话${c.usage.truncated || c.usage.omittedTurns ? " · 上下文已精简" : ""}`
                : "文章资料与最近对话会自动带入"}
            </span>
            <small>⌘ / Ctrl + Enter 发送</small>
          </div>
        </>
      }
    />
  );
}
