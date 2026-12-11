import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowUpRight, Check, MessageCircle, RefreshCw, X } from "lucide-react";
import { encode } from "uqr";
import type { Api } from "./api.ts";
import type { FeishuReadiness, FeishuStatus } from "../feishu.ts";

const issueLabels: Record<string, string> = {
  credentials: "飞书拒绝了应用凭据",
  unpublished: "应用尚未发布",
  review: "应用正在等待管理员审核",
  unreadable: "应用检查权限尚未生效",
  scopes: "应用缺少所需权限",
  events: "应用尚未订阅接收消息事件",
};

function ScanCode({ url }: { url: string }) {
  const { size, path } = React.useMemo(() => {
    const code = encode(url);
    const path = code.data.flatMap((row, y) =>
      row.flatMap((dark, x) => dark ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []),
    ).join("");
    return { size: code.size + 8, path };
  }, [url]);
  return (
    <svg className="scys-feishu-qr" role="img" aria-label="飞书创建机器人二维码"
      viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

export function isFeishuOnline(state: FeishuStatus | undefined) {
  return state?.phase === "created" && state.state === "running" && state.status === 1;
}

export function FeishuDialog({ api, connected, close, state, setState, restoreFocus }: {
  api: Api;
  connected: boolean;
  close(): void;
  state: FeishuStatus | undefined;
  setState(state: FeishuStatus): void;
  restoreFocus(): void;
}) {
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [statusError, setStatusError] = React.useState("");
  const online = isFeishuOnline(state);
  const [readiness, setReadiness] = React.useState<FeishuReadiness>();
  const polling = state?.phase === "starting" || state?.phase === "scan"
    || (state?.phase === "created" && state.state === "starting");

  React.useEffect(() => {
    const abort = new AbortController();
    let timeout: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const next = await api.feishuStatus(abort.signal);
        if (!abort.signal.aborted) {
          setState(next);
          setStatusError("");
          if (next.phase === "scan" || next.phase === "starting" || next.phase === "created")
            timeout = setTimeout(read, 1800);
        }
      } catch (cause) {
        if (!abort.signal.aborted) {
          setStatusError(cause instanceof Error ? cause.message : "暂时无法读取飞书连接");
          timeout = setTimeout(read, 3000);
        }
      }
    }
    if (!busy) void read();
    return () => { abort.abort(); clearTimeout(timeout); };
  }, [api, busy, setState]);

  async function change(scan: boolean) {
    setBusy(true);
    setError("");
    try {
      setState(await (scan ? api.startFeishu() : api.cancelFeishu()));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "飞书连接失败");
    } finally {
      setBusy(false);
    }
  }

  async function check() {
    setChecking(true);
    setError("");
    try {
      setReadiness(await api.checkFeishu());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "暂时无法检查飞书连接");
    } finally {
      setChecking(false);
    }
  }

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="scys-overlay" />
        <Dialog.Content
          className="scys-dialog scys-feishu-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocus();
          }}
        >
          <header className="scys-feishu-header">
            <Dialog.Title>飞书助手</Dialog.Title>
            <Dialog.Close className="scys-icon-button" aria-label="关闭飞书助手">
              <X size={18} aria-hidden />
            </Dialog.Close>
          </header>
          <Dialog.Description className={online ? "scys-visually-hidden" : undefined}>
            在飞书私聊「生财知识库」机器人即可提问。
          </Dialog.Description>
          {(error || statusError) && <p className="scys-feishu-feedback" role="alert">{error || statusError}</p>}
          {state?.phase === "unavailable" && (
            <p>请在当前 Harness 的插件管理器中启用原生 IM 组合包（@deepseek-ai/dsh-im-bundle）。</p>
          )}
          {state?.phase === "error" && <p role="alert">{state.message}</p>}
          {state?.phase === "starting" && <p role="status">正在生成二维码…</p>}
          {state?.phase === "scan" && (
            <>
              <ScanCode url={state.url} />
              <p>用飞书扫码，确认创建应用和机器人。</p>
              <a href={state.url} target="_blank" rel="noreferrer">打开飞书创建页面 ↗</a>
            </>
          )}
          {state?.phase === "created" && (
            <>
              <div className="scys-feishu-bot">
                <div className="scys-feishu-bot-icon"><MessageCircle size={20} aria-hidden /></div>
                <div className="scys-feishu-bot-detail">
                  <strong>生财知识库</strong>
                  <span>{online ? "在飞书私聊中提问" : "等待飞书连接"}</span>
                </div>
                <span className="scys-feishu-status" data-online={online} role="status">
                  {online && <Check size={13} aria-hidden />}
                  {online ? "已连接" : "未就绪"}
                </span>
              </div>
              {!online && <p className="scys-feishu-feedback">可检查应用发布和事件订阅。</p>}
              {readiness?.kind === "ready" && (
                <p className="scys-feishu-feedback" role="status">应用权限和事件订阅已就绪。</p>
              )}
              {readiness?.kind === "unknown" && (
                <p className="scys-feishu-feedback" role="status">暂时无法读取飞书应用状态。</p>
              )}
              {readiness?.issues.map(({ code, url }) => (
                <p className="scys-feishu-feedback" key={code}>{issueLabels[code] ?? "请检查飞书应用设置"}{" "}
                  {url && <a href={url} target="_blank" rel="noreferrer">打开飞书配置 ↗</a>}
                </p>
              ))}
            </>
          )}
          {!connected && state?.phase !== "created" && <p>请先连接生财账号。</p>}
          <div className="scys-feishu-actions">
            {polling && state?.phase !== "created" && (
              <button className="scys-button" disabled={busy} onClick={() => void change(false)}>
                取消扫码
              </button>
            )}
            {(state?.phase === "idle" || state?.phase === "error") && (
              <button className="scys-button scys-primary" disabled={busy || !connected} onClick={() => void change(true)}>
                扫码创建机器人
              </button>
            )}
            {state?.phase === "created" && (
              <>
                <button className="scys-feishu-check" disabled={checking} onClick={() => void check()}>
                  <RefreshCw size={15} aria-hidden />
                  {checking ? "检查中…" : "检查连接"}
                </button>
                <a className="scys-feishu-open" href={state.url} target="_blank" rel="noreferrer">
                  在飞书打开
                  <ArrowUpRight size={16} aria-hidden />
                </a>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
