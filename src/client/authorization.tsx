import React from "react";
import { toast } from "sonner";
import { safeUrl } from "../contracts.ts";
import type { Api, Status } from "./api.ts";
export interface AuthorizationContext {
  openExternal?(url: string): Promise<unknown>;
}
function pause(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const done = () => {
      signal.removeEventListener("abort", abort);
      resolve();
    };
    const timer = setTimeout(done, 800);
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
}
export function useAuthorization(
  api: Api,
  onConnected: (status: Status) => void,
  context?: AuthorizationContext,
) {
  const [phase, setPhase] = React.useState<
      "idle" | "preparing" | "waiting" | "verifying"
    >("idle"),
    [url, setUrl] = React.useState(""),
    [error, setError] = React.useState("");
  const active = React.useRef<AbortController | null>(null),
    popup = React.useRef<Window | null>(null);
  React.useEffect(
    () => () => {
      if (active.current) {
        active.current.abort();
        void api.oauthCancel().catch(() => {});
      }
      popup.current?.close();
    },
    [api],
  );
  async function start() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPhase("preparing");
    setError("");
    setUrl("");
    if (!context?.openExternal) {
      popup.current = window.open("about:blank", "_blank");
      if (popup.current) popup.current.opener = null;
    }
    try {
      const next = await api.oauthStart(controller.signal);
      controller.signal.throwIfAborted();
      if (next.authorizationUrl) {
        const target = safeUrl(next.authorizationUrl);
        if (!target) throw new Error("官方授权地址无效，请重试");
        setUrl(target);
        setPhase("waiting");
        if (context?.openExternal) {
          const result = await context.openExternal(target);
          if (
            result &&
            typeof result === "object" &&
            "success" in result &&
            result.success === false
          )
            throw new Error("无法打开浏览器，请重试");
        } else if (popup.current) popup.current.location.href = target;
      }
      const deadline = Date.now() + 185_000;
      while (!controller.signal.aborted) {
        const status = await api.status(controller.signal);
        controller.signal.throwIfAborted();
        const state = status.authorization?.state;
        if (state === "connected" && status.configured) {
          onConnected(status);
          toast.success("生财有术连接成功");
          setPhase("idle");
          setUrl("");
          popup.current?.close();
          popup.current = null;
          return;
        }
        if (state === "error" || state === "cancelled")
          throw new Error(
            status.authorization?.message ?? "授权未完成，请重试",
          );
        if (Date.now() > deadline) throw new Error("等待授权超时，请重新连接");
        setPhase(state === "verifying" ? "verifying" : "waiting");
        await pause(controller.signal);
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        const message = (e as Error).message;
        setError(message);
        toast.error(message);
        setPhase("idle");
        await api.oauthCancel().catch(() => {});
        popup.current?.close();
        popup.current = null;
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  }
  async function cancel() {
    active.current?.abort();
    active.current = null;
    popup.current?.close();
    popup.current = null;
    setPhase("idle");
    setUrl("");
    setError("");
    try {
      await api.oauthCancel();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  async function reopen() {
    if (!url) return;
    try {
      if (context?.openExternal) await context.openExternal(url);
      else {
        popup.current = window.open(url, "_blank", "noopener,noreferrer");
      }
    } catch {
      toast.error("无法打开浏览器，请重试");
    }
  }
  return { phase, error, url, start, cancel, reopen };
}
export function AuthorizationControl({
  control,
  reconnect = false,
}: {
  control: ReturnType<typeof useAuthorization>;
  reconnect?: boolean;
}) {
  const pending = control.phase !== "idle";
  return (
    <div className="scys-authorization">
      <button
        type="button"
        className="scys-button scys-primary"
        disabled={pending}
        onClick={() => void control.start()}
      >
        {control.phase === "preparing"
          ? "正在准备授权…"
          : control.phase === "verifying"
            ? "正在验证连接…"
            : pending
              ? "等待浏览器授权…"
              : reconnect
                ? "重新授权连接"
                : "连接生财"}
      </button>
      {pending && (
        <>
          <p role="status">
            {control.phase === "verifying"
              ? "授权已收到，正在验证连接"
              : "请在浏览器完成生财授权"}
          </p>
          <div className="scys-authorization-actions">
            {control.url && (
              <button
                type="button"
                className="scys-text-button"
                onClick={() => void control.reopen()}
              >
                重新打开授权页面 ↗
              </button>
            )}
            <button
              type="button"
              className="scys-text-button"
              onClick={() => void control.cancel()}
            >
              取消授权
            </button>
          </div>
        </>
      )}
      {control.error && (
        <p className="scys-field-error" role="alert">
          {control.error}
        </p>
      )}
    </div>
  );
}
