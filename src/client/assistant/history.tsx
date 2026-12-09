import type { AssistantController } from "./use-assistant.ts";
export function AssistantHistory({
  controller: c,
}: {
  controller: AssistantController;
}) {
  return (
    <div className="scys-ai-history">
      <header>
        <strong>生财对话历史</strong>
        <button type="button" onClick={() => c.setHistoryOpen(false)}>
          返回对话
        </button>
      </header>
      {!c.history.length ? (
        <p>发送消息后，对话会保存在这里。</p>
      ) : (
        c.history.map((row) => (
          <button
            key={row.id}
            type="button"
            onClick={() => void c.restore(row.id)}
          >
            <span>{row.title}</span>
            <small>
              {row.count} 轮 ·{" "}
              {new Date(row.updatedAt).toLocaleDateString("zh-CN")}
            </small>
          </button>
        ))
      )}
    </div>
  );
}
