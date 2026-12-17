import { readFeishuDocument, type ReadFeishuDocument } from "./feishu-document.ts";
import { createAssistantStore } from "./assistant/store.ts";
import { createAssistantService } from "./assistant/service.ts";
import { createAssistantRoutes } from "./assistant/routes.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createKnowledgeTool } from "./knowledge-tool.ts";
import { API_PATH } from "./plugin.ts";
import {
  createFeishuSetup,
  FEISHU_BOT_LABEL,
  FEISHU_PRESET,
  filterFeishuMessage,
  type FeishuConnector,
} from "./feishu.ts";
import type { AssistantLlm, ModelSelection } from "./assistant/service.ts";
import { createFollowStore } from "./local-follows.ts";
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
import { ScysError, record, TOPIC_COMMENT_MAX_PAGES, TOPIC_COMMENT_PAGE_SIZE } from "./contracts.ts";
import type { RemoteConfig, FeedQuery } from "./contracts.ts";
import { buildTopicQuery, parseAuthorRef, favoriteId } from "./query.ts";
import { normalizeMenus, normalizeFeed, normalizeDetail, normalizeComments, normalizeProfile, normalizeFolders, normalizeMembership } from "./normalize.ts";
interface KnowledgeAgent {
  ctx: {
    tools: { register(tool: ReturnType<typeof createKnowledgeTool>): () => void };
  };
}
interface HostServices {
  imConnector: FeishuConnector;
  agentPresets: {
    register(definition: {
      id: string;
      name: string;
      plugins: { name: string }[];
    }): Promise<() => Promise<void>>;
  };
  agents: { get(sessionId: string): KnowledgeAgent | undefined };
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
  provide?(name: "scysKnowledge", service: { tool: ReturnType<typeof createKnowledgeTool> }): void;
  inject?(names: string[], activate: (scope: HostContext) => void): unknown;
  on?(event: "im/message", callback: typeof filterFeishuMessage, options: { prepend: true }): () => void;
  on?(event: "agent/disposed", callback: (payload: { agent: KnowledgeAgent }) => void): () => void;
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
  readDocument: ReadFeishuDocument = readFeishuDocument,
) {
  const followStores = new WeakMap<Client, ReturnType<typeof createFollowStore>>();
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
  async function trackMcpError(error: ReturnType<typeof publicError>, signal: AbortSignal) {
    if (signal.aborted) return;
    if (["AUTH_REQUIRED", "AUTH_FAILED", "FORBIDDEN", "CONNECTION_FAILED", "TIMEOUT"].includes(error.code)) {
      const old = client;
      client = undefined;
      opening = undefined;
      connectionState = "error";
      failure = error;
      await old?.close().catch(() => {});
    }
    if (error.code === "MCP_RATE_LIMITED" && error.retryAfterSeconds !== undefined)
      blockedUntil = Date.now() + error.retryAfterSeconds * 1000;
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
      const knowledgeSessions = new Map<KnowledgeAgent, () => void>();
      const knowledgeTool = createKnowledgeTool(async (name, args, signal) => {
        const activeSignal = AbortSignal.any([
          signal,
          lifetime.signal,
          generation.signal,
          AbortSignal.timeout(45_000),
        ]);
        try {
          const active = await getClient(activeSignal);
          return await active.call(name, args, activeSignal);
        } catch (error) {
          await trackMcpError(publicError(error), activeSignal);
          throw error;
        }
      });
      ctx.provide?.("scysKnowledge", { tool: knowledgeTool });
      let presetReady: Promise<boolean> | undefined;
      ctx.inject?.(["imConnector", "agentPresets"], (scope) => {
        const presets = scope.get("agentPresets");
        if (!presets) return;
        const registration = presets.register({
          id: FEISHU_PRESET,
          name: FEISHU_BOT_LABEL + "（飞书）",
          plugins: [{ name: "dsh-scys-workbench/feishu-agent" }],
        });
        presetReady = registration.then(() => true, () => false);
        scope.effect(() => async () => {
          presetReady = undefined;
          const unregister = await registration.catch(() => undefined);
          await unregister?.();
        });
      });
      ctx.on?.("im/message", filterFeishuMessage, { prepend: true });
      const feishu = createFeishuSetup({
        cwd: root,
        getConnector: () => ctx.get?.("imConnector"),
        getModel: async () => {
          if (!(await presetReady))
            throw new ScysError("FEISHU_PRESET_UNAVAILABLE", "当前 Harness 无法加载生财飞书预设", 409);
          return ctx.get("agentDefaultModel")?.currentSelection();
        },
        isConfigured: async () => !!(await store.read()),
      });
      ctx.effect(() => () => feishu.close(), "scys: cancel Feishu setup");
      ctx.on?.("agent/disposed", ({ agent }) => {
        knowledgeSessions.get(agent)?.();
        knowledgeSessions.delete(agent);
      });
      ctx.effect(() => () => {
        for (const dispose of knowledgeSessions.values()) dispose();
        knowledgeSessions.clear();
      }, "scys: close knowledge sessions");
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
                if (path === "/feishu/check" && method === "GET") {
                  json(res, 200, await feishu.check(signal));
                  return;
                }
                if (path === "/feishu") {
                  if (method === "GET") json(res, 200, feishu.status());
                  else if (method === "POST") json(res, 202, await feishu.start());
                  else if (method === "DELETE") json(res, 200, await feishu.cancel());
                  else json(res, 405, { error: { code: "METHOD_NOT_ALLOWED", message: "不支持此操作" } });
                  return;
                }
                if (path === "/knowledge-session" && method === "POST") {
                  const { sessionId } = record(await body(req));
                  if (typeof sessionId !== "string" || !/^[\w-]{1,128}$/.test(sessionId))
                    throw new ScysError("INVALID_QUERY", "会话标识无效");
                  const agent = ctx.get?.("agents")?.get(sessionId);
                  if (!agent)
                    throw new ScysError("SESSION_UNAVAILABLE", "无法为此会话启用生财知识库", 409);
                  if (!(await store.read()))
                    throw new ScysError("NOT_CONFIGURED", "请先连接生财账号", 409);
                  signal.throwIfAborted();
                  lifetime.signal.throwIfAborted();
                  if (!knowledgeSessions.has(agent))
                    knowledgeSessions.set(agent, agent.ctx.tools.register(knowledgeTool));
                  json(res, 200, { enabled: true });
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
                if (path === "/local-follows" && (method === "GET" || method === "PUT")) {
                  const input = method === "PUT" ? await body(req) : undefined;
                  const active = await getClient(signal);
                  let follows = followStores.get(active);
                  if (!follows) {
                    // An empty profile query explicitly identifies the connected account.
                    const self = await active.call("getProfileInfo", {}, signal);
                    signal.throwIfAborted();
                    follows = createFollowStore(root, self);
                    followStores.set(active, follows);
                  }
                  const data = method === "PUT"
                    ? await follows.update(input, signal)
                    : await follows.read();
                  signal.throwIfAborted();
                  json(res, 200, data);
                  return;
                }
                if (path === "/favorites/folders" && method === "GET") {
                  const active = await getClient(signal);
                  const folders = await active.call("listMyFavoriteFolders", {}, signal);
                  json(res, 200, normalizeFolders(folders));
                  return;
                }
                if (method === "POST" && ["/favorites/status", "/favorites/add", "/favorites/move"].includes(path)) {
                  const input = record(await body(req));
                  const { entityType } = input;
                  if (entityType !== "xq_topic" && entityType !== "forum_topic")
                    throw new ScysError("INVALID_QUERY", "帖子类型无效");
                  const post = { entityType, entityId: favoriteId(input.entityId) };
                  if (path === "/favorites/status") {
                    const active = await getClient(signal);
                    const status = await active.call("getMyTopicFavoriteFolders", post, signal);
                    json(res, 200, normalizeMembership(status));
                    return;
                  }
                  const folderId = favoriteId(input.folderId);
                  const moving = path === "/favorites/move";
                  if (moving && typeof input.keepExistingFolders !== "boolean")
                    throw new ScysError("INVALID_QUERY", "请选择是否保留原收藏夹");
                  const active = await getClient(signal);
                  signal.throwIfAborted();
                  const result = moving
                    ? await active.call("moveFavorite", {
                        ...post, targetFolderIds: [folderId], keepExistingFolders: input.keepExistingFolders,
                      }, signal)
                    : await active.call("addFavorite", { ...post, folderId }, signal);
                  if (result !== true && record(result).value !== true)
                    throw new ScysError("INVALID_RESPONSE", "未确认收藏操作成功，请刷新后检查", 502);
                  json(res, 200, { ok: true });
                  return;
                }
                const profile = path === "/profile" && method === "POST"
                  ? parseAuthorRef(await body(req))
                  : null;
                const query =
                  path === "/topics" && method === "POST"
                    ? buildTopicQuery((await body(req)) as FeedQuery)
                    : null;
                let detailArgs: Record<string, unknown> | null = null;
                const comments = path === "/topics/comments" && method === "GET";
                const document = path === "/topics/document" && method === "GET";
                const pageIndex = Number(url.searchParams.get("page") ?? "1");
                const commentSort = Number(url.searchParams.get("sort") ?? "3");
                if (comments && ![1, 2, 3].includes(commentSort))
                  throw new ScysError("INVALID_QUERY", "评论排序无效");
                if (comments && (!Number.isSafeInteger(pageIndex) || pageIndex < 1 || pageIndex > TOPIC_COMMENT_MAX_PAGES))
                  throw new ScysError("INVALID_QUERY", "评论页码无效");
                if (comments || document || (path === "/topics/detail" && method === "GET")) {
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
                  !profile &&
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
                if (profile)
                  data = normalizeProfile(await active.call("getProfileInfo", profile, signal));
                else if (query)
                  data = {
                    ...normalizeFeed(
                      await active.call("searchTopic", query.args, signal),
                    ),
                    effectiveRange: query.effectiveRange,
                  };
                else if (detailArgs && comments)
                  data = normalizeComments(await active.call("pageTopicComment", {
                    ...detailArgs,
                    pageIndex,
                    commentPageSize: TOPIC_COMMENT_PAGE_SIZE,
                    sortType: commentSort,
                  }, signal));
                else if (detailArgs) {
                  const detail = normalizeDetail(await active.call("topicDetail", detailArgs, signal));
                  data = document
                    ? { xml: detail.documentUrl ? await readDocument(detail.documentUrl, signal) : null }
                    : detail;
                }
                else
                  data = normalizeMenus(
                    await active.call("listMenu", {}, signal),
                  );
                signal.throwIfAborted();
                json(res, 200, data);
              } catch (e) {
                const error = publicError(e);
                await trackMcpError(error, signal);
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
