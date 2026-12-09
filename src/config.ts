import {
  mkdir,
  readFile,
  writeFile,
  rename,
  unlink,
  chmod,
} from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { ScysError, record, SCYS_MCP_URL } from "./contracts.ts";
import type { RemoteConfig } from "./contracts.ts";
export function parseRemoteConfig(input: unknown): RemoteConfig {
  let r = record(input);
  if (typeof input === "string") {
    try {
      r = record(JSON.parse(input));
    } catch {
      throw new ScysError("INVALID_CONFIG", "请输入有效的 MCP 配置 JSON");
    }
  }
  if (r.mcpServers !== undefined) {
    const servers = Object.values(record(r.mcpServers));
    if (servers.length !== 1)
      throw new ScysError("INVALID_CONFIG", "请仅保留一个生财 MCP 服务");
    r = record(servers[0]);
  }
  if (
    r.command !== undefined ||
    r.args !== undefined ||
    r.env !== undefined ||
    r.oauth !== undefined ||
    (r.auth !== undefined && r.auth !== "oauth") ||
    (r.type !== undefined &&
      !["http", "streamable-http"].includes(String(r.type)))
  )
    throw new ScysError(
      "INVALID_CONFIG",
      "请使用官方远程 HTTP MCP 配置；暂不支持命令、旧 SSE 或外部 OAuth 配置",
    );
  let url: URL;
  try {
    url = new URL(typeof r.url === "string" ? r.url : "");
  } catch {
    throw new ScysError("INVALID_CONFIG", "请填写官方提供的 MCP 服务地址");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.hash)
    throw new ScysError(
      "INVALID_CONFIG",
      "MCP 地址必须使用 HTTPS，且不能包含用户信息或片段",
    );
  if (
    r.headers !== undefined &&
    (typeof r.headers !== "object" ||
      r.headers === null ||
      Array.isArray(r.headers))
  )
    throw new ScysError("INVALID_CONFIG", "认证 Header 格式无效");
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(record(r.headers))) {
    if (
      !/^[!#$%&'*+.^_`|~\w-]+$/.test(key) ||
      typeof value !== "string" ||
      /[\r\n\0]/.test(value) ||
      ["host", "content-length", "connection", "transfer-encoding"].includes(
        key.toLowerCase(),
      )
    )
      throw new ScysError("INVALID_CONFIG", "认证 Header 格式无效");
    headers[key] = value;
  }
  if (
    r.auth === "oauth" &&
    (url.href !== SCYS_MCP_URL || Object.keys(headers).length)
  )
    throw new ScysError("INVALID_CONFIG", "浏览器授权仅用于生财官方 MCP 地址");
  return {
    url: url.href,
    headers,
    ...(r.auth === "oauth" ? { auth: "oauth" as const } : {}),
  };
}
export function publicEndpoint(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}
export function createConfigStore(root: string) {
  const path = join(root, "connection.json");
  return {
    async read(): Promise<RemoteConfig | null> {
      try {
        return parseRemoteConfig(JSON.parse(await readFile(path, "utf8")));
      } catch (e) {
        if (record(e).code === "ENOENT") return null;
        throw new ScysError("INVALID_CONFIG", "连接配置损坏，请重新保存", 409);
      }
    },
    async save(config: RemoteConfig) {
      await mkdir(root, { recursive: true, mode: 0o700 });
      await chmod(root, 0o700);
      const temp = path + "." + randomUUID();
      try {
        await writeFile(temp, JSON.stringify(config), {
          mode: 0o600,
          flag: "wx",
        });
        await rename(temp, path);
      } finally {
        await unlink(temp).catch(() => {});
      }
    },
    async remove() {
      await unlink(path).catch((e) => {
        if (e.code !== "ENOENT") throw e;
      });
    },
  };
}
export function publicError(error: unknown): {
  code: string;
  message: string;
  retryAfterSeconds?: number;
} {
  if (error instanceof ScysError)
    return {
      code: error.code,
      message: error.message,
      ...(error.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: error.retryAfterSeconds }
        : {}),
    };
  const e = record(error),
    status = e.status;
  if (
    error instanceof Error &&
    error.name === "McpOAuthAuthorizationRequiredError"
  )
    return { code: "AUTH_REQUIRED", message: "授权已失效，请重新连接生财" };
  if (status === 401)
    return { code: "AUTH_FAILED", message: "认证失败，请更新官方 MCP 配置" };
  if (status === 403)
    return {
      code: "FORBIDDEN",
      message: "当前账号没有访问权限，请检查会员权益和授权",
    };
  if (status === 429)
    return {
      code: "MCP_RATE_LIMITED",
      message: "请求过于频繁，请稍后手动重试",
    };
  if (error instanceof Error && /abort|cancel/i.test(error.name))
    return { code: "CANCELLED", message: "请求已取消" };
  if (error instanceof Error && /timeout/i.test(error.name))
    return { code: "TIMEOUT", message: "连接超时，请检查网络后重试" };
  return {
    code: "CONNECTION_FAILED",
    message: "连接失败，请检查网络和官方 MCP 配置",
  };
}
