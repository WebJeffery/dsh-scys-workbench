import { API_PATH } from "../../plugin.ts";
import { ApiError } from "../api.ts";
import type {
  AssistantConversation,
  AssistantPreferences,
  AssistantEvent,
} from "../../assistant/contracts.ts";
export interface AvailableModel {
  provider: string;
  id: string;
  name: string;
  providerName: string;
  isDefault: boolean;
  efforts: string[];
}
export function createAssistantApi(
  request: typeof fetch = (...args) => fetch(...args),
) {
  const url = (path: string) => API_PATH + "/assistant" + path;
  async function call<T>(
    path: string,
    method = "GET",
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const response = await request(url(path), {
      method,
      signal,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    if (!response.ok) throw new ApiError(data.error ?? {});
    return data;
  }
  return {
    cancel: (conversationId: string, generationId: string) =>
      call("/cancel", "POST", { conversationId, generationId }),
    models: (signal?: AbortSignal) =>
      call<AvailableModel[]>("/models", "GET", undefined, signal),
    list: (signal?: AbortSignal) =>
      call<(Omit<AssistantConversation, "turns"> & { count: number })[]>(
        "/conversations",
        "GET",
        undefined,
        signal,
      ),
    read: (id: string, signal?: AbortSignal) =>
      call<AssistantConversation>(
        "/conversations/" + encodeURIComponent(id),
        "GET",
        undefined,
        signal,
      ),
    preferences: (signal?: AbortSignal) =>
      call<AssistantPreferences>("/preferences", "GET", undefined, signal),
    savePreferences: (patch: unknown, signal?: AbortSignal) =>
      call<AssistantPreferences>("/preferences", "PATCH", patch, signal),
    async *discuss(
      input: unknown,
      signal: AbortSignal,
    ): AsyncGenerator<AssistantEvent> {
      const response = await request(url("/discuss"), {
        method: "POST",
        signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!response.ok) {
        const data = await response.json();
        throw new ApiError(data.error ?? {});
      }
      if (!response.body) throw Error("模型响应为空");
      const reader = response.body.getReader(),
        decoder = new TextDecoder();
      let buffer = "",
        done = false;
      function parse(line: string): AssistantEvent {
        const event = JSON.parse(line);
        if (event.type === "error")
          throw new ApiError({ message: event.message, code: event.code });
        if (
          !["text-delta", "context", "continuing", "done"].includes(event.type)
        )
          throw Error("助手响应格式无效");
        if (event.type === "done") done = true;
        return event;
      }
      try {
        while (true) {
          signal.throwIfAborted();
          const part = await reader.read();
          buffer += decoder.decode(part.value, { stream: !part.done });
          if (buffer.length > 8_000_000) throw Error("助手响应过大");
          let newline;
          while ((newline = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, newline).trim();
            buffer = buffer.slice(newline + 1);
            if (line) yield parse(line);
          }
          if (part.done) break;
        }
        if (buffer.trim()) yield parse(buffer);
        if (!done) throw Error("回复中断，内容未确认保存，请重试");
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    },
  };
}
export type AssistantApi = ReturnType<typeof createAssistantApi>;
