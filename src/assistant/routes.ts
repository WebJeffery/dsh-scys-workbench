import type { IncomingMessage, ServerResponse } from "node:http";
import { ScysError, record } from "../contracts.ts";
import type { AssistantStore } from "./store.ts";
import type { AssistantService } from "./service.ts";
async function body(req: IncomingMessage) {
  let n = 0;
  const chunks = [];
  for await (const chunk of req) {
    n += chunk.length;
    if (n > 4_000_000) throw new ScysError("TOO_LARGE", "请求内容过大", 413);
    chunks.push(Buffer.from(chunk));
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new ScysError("INVALID_JSON", "请求 JSON 格式无效", 400);
  }
}
function json(res: ServerResponse, value: unknown) {
  res.writeHead(200, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(value));
}
export function createAssistantRoutes({
  service,
  store,
}: {
  service: AssistantService;
  store: AssistantStore;
}) {
  return async function route(
    path: string,
    req: IncomingMessage,
    res: ServerResponse,
    signal: AbortSignal,
  ) {
    if (path === "/assistant/cancel" && req.method === "POST") {
      const input = record(await body(req));
      await service.cancel(
        String(input.conversationId ?? ""),
        String(input.generationId ?? ""),
      );
      json(res, { stopped: true });
      return;
    }
    if (path === "/assistant/models" && req.method === "GET") {
      json(res, await service.models());
      return;
    }
    if (path === "/assistant/conversations" && req.method === "GET") {
      json(res, await store.list());
      return;
    }
    if (path.startsWith("/assistant/conversations/") && req.method === "GET") {
      json(
        res,
        await store.read(path.slice("/assistant/conversations/".length)),
      );
      return;
    }
    if (path === "/assistant/preferences" && req.method === "GET") {
      json(res, await store.preferences());
      return;
    }
    if (path === "/assistant/preferences" && req.method === "PATCH") {
      const v = record(await body(req));
      if (Object.keys(v).some((k) => !["width", "model", "effort"].includes(k)))
        throw new ScysError("ASSISTANT_INVALID", "设置格式无效");
      json(res, await store.savePreferences(v));
      return;
    }
    if (path === "/assistant/discuss" && req.method === "POST") {
      const input = await body(req);
      const iterator = service.run(input, signal);
      try {
        const first = await iterator.next();
        res.writeHead(200, {
          "content-type": "application/x-ndjson; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        });
        const write = async (event: unknown) => {
          signal.throwIfAborted();
          if (!res.write(JSON.stringify(event) + "\n"))
            await new Promise<void>((resolve, reject) => {
              const abort = () => {
                  cleanup();
                  reject(signal.reason);
                },
                drain = () => {
                  cleanup();
                  resolve();
                },
                cleanup = () => {
                  signal.removeEventListener("abort", abort);
                  res.off("drain", drain);
                };
              signal.addEventListener("abort", abort, { once: true });
              res.once("drain", drain);
              if (signal.aborted) abort();
            });
        };
        if (!first.done) await write(first.value);
        for await (const event of iterator) await write(event);
        res.end();
      } catch (e) {
        if (res.headersSent) {
          if (!res.destroyed) {
            res.end(
              JSON.stringify({
                type: "error",
                code: e instanceof ScysError ? e.code : "MODEL_FAILED",
                message:
                  e instanceof ScysError
                    ? e.message
                    : "模型调用失败，请检查配置或重试",
              }) + "\n",
            );
          }
        } else throw e;
      } finally {
        await iterator.return(undefined);
      }
      return;
    }
    throw new ScysError("NOT_FOUND", "接口不存在", 404);
  };
}
