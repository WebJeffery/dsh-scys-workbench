import React from "react";
import { ArrowUp } from "lucide-react";
import { toast } from "sonner";
import { MAX_KNOWLEDGE_QUESTION_LENGTH } from "./knowledge-chat.ts";

export function KnowledgeComposer({
  connected,
  submit,
  open,
}: {
  connected: boolean;
  submit?: (question: string) => Promise<string>;
  open?: (sessionId: string) => void;
}) {
  const [question, setQuestion] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const pending = React.useRef(false);
  const canSubmit = connected && !!submit && !!open;

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!connected || !submit || !open || !question.trim() || pending.current)
      return;

    pending.current = true;
    setSending(true);
    try {
      const sessionId = await submit(question);
      setQuestion("");
      open(sessionId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "暂时无法发送问题");
    } finally {
      pending.current = false;
      setSending(false);
    }
  }

  return (
    <footer className="scys-knowledge-footer">
      <form
        className="scys-knowledge-composer"
        aria-label="生财知识库问答"
        onSubmit={send}
      >
        <textarea
          rows={1}
          aria-label="向生财知识库提问"
          placeholder={
            !connected
              ? "连接生财账号后提问"
              : !canSubmit
                ? "当前 Harness 无法创建会话"
                : "问问生财知识库…"
          }
          value={question}
          disabled={!canSubmit || sending}
          maxLength={MAX_KNOWLEDGE_QUESTION_LENGTH}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing &&
              event.keyCode !== 229
            ) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button
          type="submit"
          className="scys-ai-send"
          aria-label={sending ? "正在创建会话" : "发送并新建会话"}
          title={sending ? "正在创建会话" : "发送并新建会话"}
          disabled={!canSubmit || sending || !question.trim()}
        >
          <ArrowUp aria-hidden size={18} />
        </button>
      </form>
    </footer>
  );
}
