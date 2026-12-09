import {
  startMcpSignIn,
  completeMcpSignIn,
  listenForLoopbackSignIn,
  waitForLoopbackSignIn,
  createMcpAuthProvider,
} from "@earendil-works/pi-mcp/oauth";
import type {
  McpLoopbackCallback,
  McpOAuthServerStore,
} from "@earendil-works/pi-mcp/oauth";
import { createOAuthStore } from "./oauth-store.ts";
import { ScysError, SCYS_MCP_URL, record } from "./contracts.ts";
export { SCYS_MCP_URL } from "./contracts.ts";

export interface AuthorizationStatus {
  state:
    | "idle"
    | "preparing"
    | "waiting"
    | "verifying"
    | "connected"
    | "cancelled"
    | "error";
  message?: string;
}
export interface AuthorizationStart {
  state: AuthorizationStatus["state"];
  authorizationUrl?: string;
}
export function createScysOAuth(
  root: string,
  options: {
    serverUrl?: string;
    onAuthorized: (signal: AbortSignal) => Promise<void>;
  },
) {
  const serverUrl = options.serverUrl ?? SCYS_MCP_URL,
    storage = createOAuthStore(root, serverUrl),
    settings = {
      clientName: "Aivio 生财有术",
      clientRegistration: "dcr" as const,
      scope: "mcp",
    };
  let state: AuthorizationStatus = { state: "idle" },
    active:
      | {
          controller: AbortController;
          ready: Promise<AuthorizationStart>;
          done?: Promise<void>;
          loop?: McpLoopbackCallback;
        }
      | undefined,
    disposed = false;
  let stopping: Promise<void> | undefined;
  const providers = new Set<ReturnType<typeof createMcpAuthProvider>>();
  function authProvider() {
    const provider = createMcpAuthProvider({
      serverUrl,
      store: storage.lease(),
      settings: () => settings,
      clientName: settings.clientName,
      onChallenge: () => {},
    });
    providers.add(provider);
    return provider;
  }
  async function drainRefreshes() {
    await Promise.allSettled(
      [...providers].map((provider) => provider.settled()),
    );
    await storage.lease().withRefreshLock(async () => {});
  }
  async function clearTransient(
    store: McpOAuthServerStore,
    expectedState?: string,
  ) {
    await store.withRefreshLock(async () => {
      const saved = await store.load();
      if (saved && (!expectedState || saved.oauthState === expectedState)) {
        delete saved.codeVerifier;
        delete saved.oauthState;
        await store.save(saved);
      }
    });
  }
  function start(): Promise<AuthorizationStart> {
    if (disposed)
      return Promise.reject(new ScysError("CLOSED", "插件已停用", 409));
    if (stopping) return stopping.then(() => start());
    if (active) return active.ready;
    const controller = new AbortController();
    state = { state: "preparing" };
    const entry = {
      controller,
      ready: undefined as unknown as Promise<AuthorizationStart>,
      done: undefined as Promise<void> | undefined,
      loop: undefined as McpLoopbackCallback | undefined,
    };
    active = entry;
    const timer = setTimeout(() => controller.abort(), 180_000);
    timer.unref();
    async function finish() {
      clearTimeout(timer);
      await entry.loop?.callback.close().catch(() => {});
      if (active === entry) active = undefined;
    }
    entry.ready = (async () => {
      const store = storage.lease();
      const signal = controller.signal;
      if ((await store.load())?.tokens) {
        try {
          await options.onAuthorized(signal);
          signal.throwIfAborted();
          state = { state: "connected" };
          await finish();
          return { state: "connected" as const };
        } catch (e) {
          signal.throwIfAborted();
          if (
            record(e).status !== 401 &&
            !(
              e instanceof Error &&
              e.name === "McpOAuthAuthorizationRequiredError"
            )
          )
            throw e;
        }
      }
      entry.loop = await listenForLoopbackSignIn({
        serverUrl,
        store,
        settings,
        renderPage: (page) =>
          `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>生财有术授权</title><body style="font:16px/1.8 system-ui;padding:48px"><h1>${page.ok ? "已收到授权回调" : "授权未完成"}</h1><p>${page.ok ? "请返回应用查看连接结果，此页面可以关闭。" : "请返回应用重新连接。"}</p></body></html>`,
      });
      signal.throwIfAborted();
      const signInOptions = {
        serverUrl,
        store,
        settings,
        clientName: settings.clientName,
        redirectUrl: entry.loop.redirectUrl,
        signal,
      };
      const preparing = setTimeout(() => controller.abort(), 30_000);
      let authorization;
      try {
        authorization = await startMcpSignIn(signInOptions);
      } finally {
        clearTimeout(preparing);
      }
      signal.throwIfAborted();
      if (authorization.kind === "authorized") {
        state = { state: "verifying" };
        await options.onAuthorized(signal);
        signal.throwIfAborted();
        state = { state: "connected" };
        await finish();
        return { state: "connected" as const };
      }
      state = { state: "waiting" };
      entry.done = (async () => {
        const response = await waitForLoopbackSignIn({
          callback: entry.loop!.callback,
          authorization,
          signal,
        });
        state = { state: "verifying" };
        await completeMcpSignIn({ ...signInOptions, authorization, response });
        signal.throwIfAborted();
        await clearTransient(store, authorization.state);
        await options.onAuthorized(signal);
        signal.throwIfAborted();
        state = { state: "connected" };
      })()
        .catch(() => {
          if (active === entry)
            state = controller.signal.aborted
              ? { state: "cancelled", message: "授权已取消或超时，请重试" }
              : { state: "error", message: "授权或连接验证失败，请重新连接" };
        })
        .finally(finish);
      return {
        state: "waiting" as const,
        authorizationUrl: authorization.authorizationUrl,
      };
    })().catch(async () => {
      if (active === entry)
        state = controller.signal.aborted
          ? { state: "cancelled", message: "授权已取消或超时，请重试" }
          : { state: "error", message: "无法启动官方授权，请检查网络后重试" };
      await finish();
      throw new ScysError("OAUTH_FAILED", state.message ?? "授权失败", 502);
    });
    return entry.ready;
  }
  async function cancel() {
    if (stopping) return stopping;
    const entry = active;
    if (!entry) return;
    stopping = (async () => {
      entry.controller.abort();
      await entry.loop?.callback.close().catch(() => {});
      await entry.ready.catch(() => {});
      await entry.done;
      // The SDK deliberately finishes an issued refresh even after cancellation.
      // Wait for that rotation to persist before clearing only transient sign-in state.
      await drainRefreshes();
      const store = storage.lease();
      await clearTransient(store);
      state = { state: "cancelled", message: "授权已取消" };
      if (active === entry) active = undefined;
    })().finally(() => {
      stopping = undefined;
    });
    return stopping;
  }
  return {
    start,
    status: (): AuthorizationStatus => ({ ...state }),
    authProvider,
    cancel,
    async remove() {
      await cancel();
      await drainRefreshes();
      await storage.remove();
      state = { state: "idle" };
    },
    async dispose() {
      disposed = true;
      await cancel();
      await drainRefreshes();
    },
  };
}
