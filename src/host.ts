import { createAssistantStore } from "./assistant/store.ts";
import { createAssistantService } from "./assistant/service.ts";
import { createAssistantRoutes } from "./assistant/routes.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
import { API_PATH } from "./plugin.ts";
import type { AssistantLlm, ModelSelection } from "./assistant/service.ts";
import { createTagPreferenceStore } from "./tag-preferences.ts";
import { createScysOAuth, SCYS_MCP_URL } from "./oauth.ts";
import type { AuthProvider } from "@earendil-works/pi-mcp";
import { createScysClient } from "./mcp.ts";
import {
  createConfigStore,
  parseRemoteConfig,
  publicError,
  publicEndpoint,
} from "./config.ts";
import { ScysError, record } from "./contracts.ts";
import type { RemoteConfig, FeedQuery } from "./contracts.ts";
import { buildTopicQuery } from "./query.ts";
import { normalizeMenus, normalizeFeed, normalizeDetail } from "./normalize.ts";
interface HostServices {
  profileContext: { dir: string };
  llm: AssistantLlm;
  agentDefaultModel: { currentSelection(): ModelSelection };
}
interface RequestPeer {
  principal: { kind: string };
  signal: AbortSignal;
}
export interface HostContext {
  get<K extends keyof HostServices>(key: K): HostServices[K] | undefined;
  connection?: {
    admit(
      request: IncomingMessage,
    ): { peer: RequestPeer } | { rejection: number };
  };
  webServer: {
    register(route: {
      kind: "prefix";
      path: string;
      auth: "required";
      handler: (
        req: IncomingMessage,
        res: ServerResponse,
        peer?: RequestPeer,
      ) => Promise<void>;
    }): () => void;
  };
  effect(effect: () => () => void | Promise<void>, label?: string): unknown;
}
type Client = ReturnType<typeof createScysClient>;
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    promise
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}
function json(res: ServerResponse, status: number, body: unknown) {
  if (res.destroyed) return;
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
}
async function body(req: IncomingMessage) {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4_000_000) throw new ScysError("TOO_LARGE", "请求内容过大", 413);
    chunks.push(Buffer.from(chunk));
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new ScysError("INVALID_JSON", "请求 JSON 格式无效");
  }
}
export function createScysHost(
  root: string,
  makeClient: (
    config: RemoteConfig,
    authProvider?: AuthProvider,
  ) => Client = createScysClient,
) {
  const store = createConfigStore(root),
    tagPreferences = createTagPreferenceStore(root);
  let client: Client | undefined,
    connectionState = "unconfigured",
    failure: ReturnType<typeof publicError> | undefined;
  let disposed = false,
    generation = new AbortController(),
    opening: Promise<Client> | undefined,
    mutation: Promise<unknown> = Promise.resolve(),
    blockedUntil = 0;
  const oauth = createScysOAuth(root, {
    onAuthorized: async (signal) => {
      const config: RemoteConfig = {
        url: SCYS_MCP_URL,
        headers: {},
        auth: "oauth",
      };
      const candidate = makeClient(config, oauth.authProvider());
      let installed = false;
      try {
        await candidate.connect(
          AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
        );
        await candidate.call("listMenu", {}, signal);
        signal.throwIfAborted();
        const commit = mutation.then(async () => {
          signal.throwIfAborted();
          if (disposed) throw new ScysError("CLOSED", "插件已停用", 409);
          await reset();
          await store.save(config);
          client = candidate;
          opening = Promise.resolve(candidate);
          connectionState = "connected";
          installed = true;
        });
        mutation = commit.catch(() => {});
        await commit;
      } finally {
        if (!installed) await candidate.close();
      }
    },
  });
  async function reset() {
    generation.abort();
    generation = new AbortController();
    const old = client;
    client = undefined;
    opening = undefined;
    connectionState = "configured";
    failure = undefined;
    blockedUntil = 0;
    await old?.close();
  }
  async function configure(input: unknown, remove = false) {
    const next = remove ? null : parseRemoteConfig(input);
    await oauth.remove();
    const run = mutation.then(async () => {
      await reset();
      if (next) await store.save(next);
      else await store.remove();
      connectionState = next ? "configured" : "unconfigured";
    });
    mutation = run.catch(() => {});
    return run;
  }
  async function getClient(signal: AbortSignal): Promise<Client> {
    await mutation;
    if (disposed) throw new ScysError("CLOSED", "插件已停用", 409);
    signal.throwIfAborted();
    if (blockedUntil > Date.now())
      throw new ScysError(
        "MCP_RATE_LIMITED",
        "请求过于频繁，请等待后重试",
        429,
        Math.ceil((blockedUntil - Date.now()) / 1000),
      );
    if (!opening) {
      const token = generation.signal;
      opening = (async () => {
        const config = await store.read();
        token.throwIfAborted();
        if (!config)
          throw new ScysError(
            "NOT_CONFIGURED",
            "请先配置生财官方 MCP 连接",
            409,
          );
        const current = makeClient(
          config,
          config.auth === "oauth" ? oauth.authProvider() : undefined,
        );
        client = current;
        connectionState = "connecting";
        await current.connect(
          AbortSignal.any([token, AbortSignal.timeout(30_000)]),
        );
        token.throwIfAborted();
        connectionState = "connected";
        failure = undefined;
        return current;
      })().catch((e) => {
        if (token === generation.signal) {
          opening = undefined;
          connectionState = "error";
          failure = publicError(e);
        }
        throw e;
      });
    }
    return abortable(opening, signal);
  }
  async function status() {
    await mutation;
    const config = await store.read();
    return {
      configured: !!config,
      endpoint: config ? publicEndpoint(config.url) : null,
      authorization: oauth.status(),
      auth: config?.auth ?? "manual",
      state: config
        ? connectionState === "unconfigured"
          ? "configured"
          : connectionState
        : "unconfigured",
      ...(failure ? { error: failure } : {}),
    };
  }
  return {
    apply(ctx: HostContext) {
      const lifetime = new AbortController();
      const assistantStore = createAssistantStore(root);
      const assistant = createAssistantService({
        store: assistantStore,
        getLlm: () => ctx.get("llm"),
        getDefaultModel: () =>
          ctx.get("agentDefaultModel")?.currentSelection() ?? null,
      });
      const assistantRoute = createAssistantRoutes({
        service: assistant,
        store: assistantStore,
      });
      ctx.effect(
        () => () => {
          lifetime.abort();
          return assistant.close();
        },
        "scys: close assistant",
      );
      ctx.effect(
        () => () => {
          disposed = true;
          generation.abort();
          return Promise.all([oauth.dispose(), client?.close()]).then(() => {});
        },
        "scys: close MCP",
      );
      ctx.effect(
        () =>
          ctx.webServer.register({
            kind: "prefix",
            path: API_PATH,
            auth: "required",
            handler: async (req, res, admittedPeer) => {
              // Earlier WebServer versions do not pass the authenticated peer.
              const admission = admittedPeer
                ? { peer: admittedPeer }
                : ctx.connection?.admit(req);
              const peer =
                admission && "peer" in admission ? admission.peer : undefined;
              if (!peer || peer.signal.aborted) {
                const status =
                  admission && "rejection" in admission
                    ? admission.rejection
                    : 401;
                json(res, status, {
                  error: { code: "UNAUTHORIZED", message: "未授权" },
                });
                return;
              }
              if (peer.principal.kind !== "owner") {
                json(res, 403, {
                  error: {
                    code: "FORBIDDEN",
                    message: "当前连接无权访问工作台",
                  },
                });
                return;
              }
              const requestAbort = new AbortController();
              const abort = () => requestAbort.abort();
              req.once("aborted", abort);
              res.once("close", abort);
              const signal = AbortSignal.any([
                requestAbort.signal,
                peer.signal,
                generation.signal,
                AbortSignal.timeout(45_000),
              ]);
              try {
                const url = new URL(req.url ?? "/", "http://plugin.local");
                const path = url.pathname.slice(API_PATH.length);
                const method = req.method;
                if (path.startsWith("/assistant/")) {
                  await assistantRoute(
                    path,
                    req,
                    res,
                    AbortSignal.any([
                      requestAbort.signal,
                      peer.signal,
                      lifetime.signal,
                    ]),
                  );
                  return;
                }
                if (path === "/tag-preferences" && method === "GET") {
                  json(res, 200, await tagPreferences.read());
                  return;
                }
                if (path === "/tag-preferences" && method === "PUT") {
                  json(res, 200, await tagPreferences.save(await body(req)));
                  return;
                }
                if (path === "/oauth/start" && method === "POST") {
                  json(
                    res,
                    200,
                    await abortable(
                      oauth.start(),
                      AbortSignal.any([
                        requestAbort.signal,
                        AbortSignal.timeout(45_000),
                      ]),
                    ),
                  );
                  return;
                }
                if (path === "/oauth/cancel" && method === "POST") {
                  await oauth.cancel();
                  json(res, 200, await status());
                  return;
                }
                if (path === "/status" && method === "GET") {
                  json(res, 200, await status());
                  return;
                }
                if (path === "/config" && method === "PUT") {
                  await configure(record(await body(req)).config);
                  json(res, 200, await status());
                  return;
                }
                if (path === "/config" && method === "DELETE") {
                  await configure(null, true);
                  json(res, 200, await status());
                  return;
                }
                if (path === "/connect" && method === "POST") {
                  const active = await getClient(signal);
                  await active.call("listMenu", {}, signal);
                  signal.throwIfAborted();
                  json(res, 200, await status());
                  return;
                }
                // Validate before connecting so invalid queries remain actionable offline.
                const query =
                  path === "/topics" && method === "POST"
                    ? buildTopicQuery((await body(req)) as FeedQuery)
                    : null;
                let detailArgs: Record<string, unknown> | null = null;
                if (path === "/topics/detail" && method === "GET") {
                  const entityId = url.searchParams.get("entityId"),
                    entityType = url.searchParams.get("entityType");
                  if (
                    !entityId ||
                    !/^\d+$/.test(entityId) ||
                    !["xq_topic", "forum_topic"].includes(entityType ?? "")
                  )
                    throw new ScysError("INVALID_QUERY", "帖子标识无效");
                  detailArgs = { entityId, entityType };
                }
                if (
                  !query &&
                  !detailArgs &&
                  !(path === "/menus" && method === "GET")
                ) {
                  json(res, 404, {
                    error: { code: "NOT_FOUND", message: "接口不存在" },
                  });
                  return;
                }
                const active = await getClient(signal);
                signal.throwIfAborted();
                let data: unknown;
                if (query)
                  data = {
                    ...normalizeFeed(
                      await active.call("searchTopic", query.args, signal),
                    ),
                    effectiveRange: query.effectiveRange,
                  };
                else if (detailArgs)
                  data = normalizeDetail(
                    await active.call("topicDetail", detailArgs, signal),
                  );
                else
                  data = normalizeMenus(
                    await active.call("listMenu", {}, signal),
                  );
                signal.throwIfAborted();
                json(res, 200, data);
              } catch (e) {
                const error = publicError(e);
                if (
                  !signal.aborted &&
                  [
                    "AUTH_REQUIRED",
                    "AUTH_FAILED",
                    "FORBIDDEN",
                    "CONNECTION_FAILED",
                    "TIMEOUT",
                  ].includes(error.code)
                ) {
                  const old = client;
                  client = undefined;
                  opening = undefined;
                  connectionState = "error";
                  failure = error;
                  await old?.close().catch(() => {});
                }
                if (
                  error.code === "MCP_RATE_LIMITED" &&
                  error.retryAfterSeconds !== undefined
                )
                  blockedUntil = Date.now() + error.retryAfterSeconds * 1000;
                json(
                  res,
                  e instanceof ScysError
                    ? e.status
                    : error.code === "AUTH_FAILED"
                      ? 401
                      : error.code === "FORBIDDEN"
                        ? 403
                        : error.code === "MCP_RATE_LIMITED"
                          ? 429
                          : 502,
                  { error },
                );
              } finally {
                req.removeListener("aborted", abort);
                res.removeListener("close", abort);
              }
            },
          }),
        "scys: API",
      );
    },
  };
}
