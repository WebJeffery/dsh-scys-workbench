import { PLUGIN_ID } from "./plugin.ts";
import type { AuthProvider } from "@earendil-works/pi-mcp";
import { McpClient, StreamableHttpTransport } from "@earendil-works/pi-mcp";
import { ScysError, record } from "./contracts.ts";
import type { RemoteConfig } from "./contracts.ts";
const requiredTools = ["listMenu", "searchTopic", "topicDetail"] as const;
const tools = [
  ...requiredTools, "pageTopicComment", "getProfileInfo", "listMyFavoriteFolders",
  "getMyTopicFavoriteFolders", "addFavorite", "moveFavorite",
] as const;
type ToolName = (typeof tools)[number];
export function createScysClient(
  config: RemoteConfig,
  authProvider?: AuthProvider,
) {
  const client = new McpClient({
    name: PLUGIN_ID,
    version: "0.1.0",
    requestTimeoutMs: 30_000,
  });
  const transport = new StreamableHttpTransport({
    url: config.url,
    headers: config.headers,
    authProvider,
    openGetStream: false,
    maxMessageBytes: 8_000_000,
    fetch: (url, init) => fetch(url, { ...init, redirect: "error" }),
  });
  let available = new Set<string>();
  let connected = false,
    closed = false,
    connecting: Promise<void> | undefined;
  async function close() {
    closed = true;
    connected = false;
    await client.close();
  }
  async function connect(signal?: AbortSignal) {
    if (closed) throw new ScysError("CLOSED", "连接已关闭，请重新连接", 409);
    signal?.throwIfAborted();
    const abort = () => {
      void close();
    };
    signal?.addEventListener("abort", abort, { once: true });
    try {
      if (!connecting)
        connecting = (async () => {
          await client.connect(transport);
          available = new Set((await client.listTools()).map((tool) => tool.name));
          for (const name of requiredTools)
            if (!available.has(name))
              throw new ScysError(
                "MISSING_TOOLS",
                "此 MCP 服务缺少生财帖子查询工具",
                502,
              );
          if (closed) throw new ScysError("CLOSED", "连接已关闭", 409);
          connected = true;
        })().catch(async (e) => {
          await close();
          throw e;
        });
      await connecting;
      signal?.throwIfAborted();
    } finally {
      signal?.removeEventListener("abort", abort);
    }
  }
  async function call(
    name: ToolName,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    if (!tools.includes(name))
      throw new ScysError("INVALID_TOOL", "不支持此操作");
    if (!connected || closed)
      throw new ScysError("NOT_CONNECTED", "请先检测连接", 409);
    if (!available.has(name))
      throw new ScysError(
        "MISSING_TOOLS",
        name === "getProfileInfo" ? "当前 MCP 服务未提供用户资料"
          : name === "pageTopicComment" ? "当前 MCP 服务未提供评论读取工具"
          : "当前 MCP 服务未提供此收藏功能，请检查生财授权",
        409,
      );
    const result = await client
      .callTool(name, args, { signal, timeoutMs: 30_000 })
      .catch((e) => {
        const data = record(record(e).data);
        if (data.code === "MCP_RATE_LIMITED") {
          const delay = data.retryAfterSeconds;
          throw new ScysError(
            "MCP_RATE_LIMITED",
            "请求过于频繁，请等待后重试",
            429,
            typeof delay === "number" && Number.isFinite(delay) && delay >= 0
              ? delay
              : undefined,
          );
        }
        throw e;
      });
    let raw: unknown = result.structuredContent;
    if (raw === undefined) {
      const blocks = result.content.filter((b) => b.type === "text");
      const value = blocks
        .map((b) => (b.type === "text" ? b.text : ""))
        .join("\n");
      try {
        raw = JSON.parse(value);
      } catch {
        if (!result.isError)
          throw new ScysError(
            "INVALID_RESPONSE",
            "MCP 返回的数据无法读取",
            502,
          );
        raw = {};
      }
    }
    if (result.isError) {
      const data = record(raw),
        error = record(data.error),
        code = data.code ?? error.code;
      const delay = data.retryAfterSeconds ?? error.retryAfterSeconds;
      if (code === "MCP_RATE_LIMITED")
        throw new ScysError(
          "MCP_RATE_LIMITED",
          "请求过于频繁，请等待后重试",
          429,
          typeof delay === "number" && Number.isFinite(delay) && delay >= 0
            ? delay
            : undefined,
        );
      throw new ScysError(
        "UPSTREAM_ERROR",
        name === "addFavorite" || name === "moveFavorite"
          ? "收藏操作未完成，请检查生财写入权限并刷新收藏状态"
          : "生财接口拒绝此请求，请检查授权和筛选条件",
        502,
      );
    }
    return raw;
  }
  return { connect, call, close };
}
