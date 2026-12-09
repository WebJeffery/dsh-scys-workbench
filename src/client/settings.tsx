import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { toast } from "sonner";
import type { Api, Status } from "./api.ts";
import { Icon } from "./icon.tsx";
export function Settings({
  api,
  onClose,
  onConfigured,
  configured,
  authorization,
  authorizing = false,
}: {
  api: Api;
  onClose: () => void;
  onConfigured: (status: Status) => void;
  configured: boolean;
  authorization?: React.ReactNode;
  authorizing?: boolean;
}) {
  const [value, setValue] = React.useState(""),
    [error, setError] = React.useState(""),
    [busy, setBusy] = React.useState(false);
  const abort = React.useRef(new AbortController());
  React.useEffect(
    () => () => {
      abort.current.abort();
    },
    [],
  );
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (authorizing) return;
    let config: unknown;
    try {
      config = JSON.parse(value);
    } catch {
      setError("请输入有效的 JSON 配置");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const saved = await api.save(config, abort.current.signal);
      onConfigured(saved);
      setValue("");
      await api.connect(abort.current.signal);
      toast.success("生财 MCP 连接成功");
      onClose();
    } catch (e) {
      if (!abort.current.signal.aborted) {
        const err = e as Error;
        setError(err.message);
        toast.error(err.message);
      }
    } finally {
      if (!abort.current.signal.aborted) setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      const removed = await api.remove(abort.current.signal);
      setValue("");
      onConfigured(removed);
      onClose();
      toast.success("连接配置已移除");
    } catch (e) {
      if (!abort.current.signal.aborted) setError((e as Error).message);
    } finally {
      if (!abort.current.signal.aborted) setBusy(false);
    }
  }
  async function detect() {
    setError("");
    setBusy(true);
    try {
      const next = await api.connect(abort.current.signal);
      onConfigured(next);
      toast.success("生财 MCP 连接正常");
    } catch (e) {
      if (!abort.current.signal.aborted) {
        setError((e as Error).message);
        toast.error((e as Error).message);
      }
    } finally {
      if (!abort.current.signal.aborted) setBusy(false);
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="scys-overlay" />
        <Dialog.Content
          className="scys-dialog"
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            document
              .querySelector<HTMLButtonElement>("[data-scys-settings]")
              ?.focus();
          }}
        >
          <header>
            <Dialog.Title>MCP 连接设置</Dialog.Title>
            <Dialog.Close className="scys-icon-button" aria-label="关闭设置">
              <Icon name="close" />
            </Dialog.Close>
          </header>
          <Dialog.Description>
            通过浏览器授权连接生财账号，无需复制配置。
          </Dialog.Description>
          <div className="scys-help-links">
            <a href="https://scys.com/mcp" target="_blank" rel="noreferrer">
              获取官方配置 ↗
            </a>
            <a
              href="https://scys.com/onepage/mcpHelp"
              target="_blank"
              rel="noreferrer"
            >
              查看接入说明 ↗
            </a>
          </div>
          {authorization}
          <details className="scys-advanced">
            <summary>手动配置（高级）</summary>
            <form onSubmit={save}>
              <label htmlFor="scys-config">官方 MCP 配置</label>
              <textarea
                disabled={authorizing}
                id="scys-config"
                autoComplete="off"
                spellCheck={false}
                rows={8}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  setError("");
                }}
                placeholder={"粘贴官方提供的 MCP 配置 JSON"}
                aria-invalid={!!error}
                aria-describedby={error ? "scys-config-error" : undefined}
              />
              {error && (
                <p
                  id="scys-config-error"
                  className="scys-field-error"
                  role="alert"
                >
                  {error}
                </p>
              )}
              <p className="scys-note">
                配置保存在当前账号的本地服务端。保存后不会回显认证凭据。
              </p>
              <footer>
                {configured && (
                  <button
                    type="button"
                    className="scys-text-button scys-danger"
                    disabled={busy || authorizing}
                    onClick={() => void remove()}
                  >
                    移除配置
                  </button>
                )}
                <span />
                {configured && (
                  <button
                    type="button"
                    className="scys-button"
                    disabled={busy || authorizing}
                    onClick={() => void detect()}
                  >
                    检测连接
                  </button>
                )}
                <Dialog.Close
                  className="scys-button"
                  disabled={busy || authorizing}
                >
                  取消
                </Dialog.Close>
                <button
                  className="scys-button scys-primary"
                  disabled={busy || authorizing || !value.trim()}
                >
                  {busy ? "正在连接…" : "保存并连接"}
                </button>
              </footer>
            </form>
          </details>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
