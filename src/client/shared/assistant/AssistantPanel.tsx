import type { ReactNode, Ref, UIEventHandler } from "react";
import { Plus, History, Maximize2, Minimize2, X, Sparkles } from "lucide-react";
export interface AssistantPanelProps {
  title: string;
  subtitle?: string;
  label: string;
  icon?: ReactNode;
  context: ReactNode;
  messages: ReactNode;
  composer: ReactNode;
  empty?: ReactNode;
  notice?: ReactNode;
  busy: boolean;
  maximized: boolean;
  onNew(): void;
  onHistory(): void;
  onToggleMaximized(): void;
  onClose(): void;
  className?: string;
  messagesRef?: Ref<HTMLDivElement>;
  onScroll?: UIEventHandler<HTMLDivElement>;
  actionLabels?: {
    new?: string;
    close?: string;
    maximize?: string;
    restore?: string;
  };
}
/** Controlled presentation only: each plugin owns its requests, evidence and persistence. */
export function AssistantPanel(p: AssistantPanelProps) {
  const controls = [
    {
      Icon: Plus,
      label: p.actionLabels?.new ?? "新对话",
      run: p.onNew,
      disabled: p.busy,
    },
    { Icon: History, label: "历史", run: p.onHistory, disabled: p.busy },
    {
      Icon: p.maximized ? Minimize2 : Maximize2,
      label: p.maximized
        ? (p.actionLabels?.restore ?? "还原")
        : (p.actionLabels?.maximize ?? "展开"),
      run: p.onToggleMaximized,
    },
    { Icon: X, label: p.actionLabels?.close ?? "关闭助手", run: p.onClose },
  ];
  return (
    <section
      className={
        "creative-assistant hotspot-plugin-chat " + (p.className ?? "")
      }
      aria-label={p.label}
      aria-busy={p.busy}
    >
      <header className="assistant-header hotspot-chat-header">
        <div className="assistant-identity hotspot-chat-identity">
          <span className="assistant-mark hotspot-chat-mark">
            {p.icon ?? <Sparkles size={18} />}
          </span>
          <div>
            <strong>{p.title}</strong>
            {p.subtitle && <span>{p.subtitle}</span>}
          </div>
        </div>
        <div className="assistant-actions hotspot-chat-actions">
          {controls.map(({ Icon, label, run, disabled }) => (
            <button
              key={label}
              className="assistant-icon hotspot-icon-button"
              type="button"
              aria-label={label}
              title={label}
              onClick={run}
              disabled={disabled}
            >
              <Icon size={17} />
            </button>
          ))}
        </div>
      </header>
      <div className="assistant-context hotspot-chat-context">{p.context}</div>
      {p.notice}
      <div
        className="assistant-messages hotspot-plugin-messages"
        ref={p.messagesRef}
        role="log"
        aria-label="讨论消息"
        onScroll={p.onScroll}
      >
        {p.empty}
        {p.messages}
      </div>
      <div className="assistant-composer-area hotspot-chat-composer-area">
        {p.composer}
      </div>
    </section>
  );
}
