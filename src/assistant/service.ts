import { ScysError, record } from "../contracts.ts";
import {
  invalid,
  sessionId,
  revision,
  text,
  parseContext,
} from "./contracts.ts";
import type { AssistantEvent } from "./contracts.ts";
import type { AssistantStore } from "./store.ts";
import { prepareAssistantContext } from "./context.ts";
export interface ModelSelection {
  provider: string;
  model: string;
}

type Effort = "low" | "medium" | "high";
interface ModelInfo {
  id: string;
  name?: string;
  reasoning?: { efforts: readonly { id: string }[] };
  context?: { contextWindow?: number };
  contextWindow?: number;
  limits?: { contextWindow?: number };
  defaultMaxTokens?: number;
  maxTokens?: number;
}
interface CallControls {
  maxTokens?: number;
  reasoningEffort?: Effort;
}
interface PreparedCall {
  config: CallControls & ModelSelection;
  stream(
    options: CallControls &
      ModelSelection & {
        system: string;
        messages: ReturnType<typeof prepareAssistantContext>["messages"];
        sessionId: string;
        signal: AbortSignal;
      },
  ): AsyncIterable<{ type: string; text?: string; reason?: { kind: string } }>;
}

export interface AssistantLlm {
  listProviders():
    | readonly { id: string; name?: string }[]
    | Promise<readonly { id: string; name?: string }[]>;
  listModels(
    provider: string,
  ): readonly ModelInfo[] | Promise<readonly ModelInfo[]>;
  prepareCall(
    selection: ModelSelection & CallControls,
    signal: AbortSignal,
    configure: (controls: CallControls, model: ModelInfo) => CallControls,
  ): Promise<PreparedCall>;
}

function isEffort(value: unknown): value is Effort {
  return value === "low" || value === "medium" || value === "high";
}

export function createAssistantService({
  store,
  getLlm,
  getDefaultModel,
}: {
  store: AssistantStore;
  getLlm: () => AssistantLlm | undefined;
  getDefaultModel: () => ModelSelection | null;
}) {
  const active = new Map<
    string,
    { controller: AbortController; generationId: string }
  >();
  const pending = new Map<string, Promise<void>>();
  let closed = false;
  async function models() {
    const llm = getLlm();
    if (!llm) return [];
    const selected = getDefaultModel();
    const rows = [];
    for (const provider of await llm.listProviders())
      for (const model of await llm.listModels(provider.id))
        if (typeof provider.id === "string" && typeof model.id === "string")
          rows.push({
            provider: provider.id,
            id: model.id,
            name: String(model.name ?? model.id),
            providerName: String(provider.name ?? provider.id),
            isDefault:
              provider.id === selected?.provider &&
              model.id === selected?.model,
            efforts: (model.reasoning?.efforts ?? [])
              .map((row) => row.id)
              .filter(isEffort),
          });
    return rows;
  }
  return {
    models,
    async *run(
      raw: unknown,
      requestSignal: AbortSignal,
    ): AsyncGenerator<AssistantEvent> {
      if (closed) throw new ScysError("CLOSED", "助手已关闭", 409);
      const input = record(raw),
        id = sessionId(input.conversationId),
        generationId = sessionId(input.generationId),
        expected = revision(input.expectedRevision),
        question = text(input.text, 20000).trim(),
        context = parseContext(input.context);
      if (context.kind === "article" && context.completeness !== "full")
        invalid("请等待文章全文加载后再发送");
      if (active.has(id))
        throw new ScysError("ASSISTANT_BUSY", "此对话正在生成，请先停止", 409);
      const controller = new AbortController(),
        signal = AbortSignal.any([requestSignal, controller.signal]);
      signal.throwIfAborted();
      active.set(id, { controller, generationId });
      let release!: () => void;
      const done = new Promise<void>((r) => {
        release = r;
      });
      pending.set(id, done);
      try {
        const conversation = await store.read(id);
        if (conversation.revision !== expected)
          throw new ScysError(
            "ASSISTANT_CONFLICT",
            "对话已更新，请从历史重新打开",
            409,
          );
        const llm = getLlm(),
          preferences = await store.preferences();
        const chosen =
          input.model === undefined
            ? (preferences.model ?? getDefaultModel())
            : record(input.model);
        if (!llm || !chosen)
          throw new ScysError(
            "MODEL_NOT_CONFIGURED",
            "请先在宿主模型设置中配置可用模型",
            409,
          );
        const selection = {
          provider: text(chosen.provider, 200),
          model: text(chosen.model, 200),
        };
        const requestedEffort = input.effort ?? preferences.effort;
        if (requestedEffort !== undefined && !isEffort(requestedEffort))
          invalid("推理强度无效");
        const effort = isEffort(requestedEffort) ? requestedEffort : undefined;
        const available = await models();
        if (
          !available.some(
            (row) =>
              row.provider === selection.provider && row.id === selection.model,
          )
        )
          throw new ScysError(
            "MODEL_UNAVAILABLE",
            "所选模型已不可用，请重新选择",
            409,
          );
        const prefix =
          input.continueFrom === undefined
            ? ""
            : text(input.continueFrom, 200000);
        let answer = prefix,
          finished = false;
        for (let segment = 0; segment < 3; segment++) {
          let inputBudget = 24000;
          const call = await llm.prepareCall(
            { ...selection, maxTokens: 16384 },
            signal,
            (controls, model) => {
              if (
                effort &&
                !model.reasoning?.efforts?.some((row) => row.id === effort)
              )
                throw new ScysError(
                  "MODEL_EFFORT",
                  "当前模型不支持所选推理强度",
                  400,
                );
              const rawWindow = Number(
                  model.context?.contextWindow ??
                    model.contextWindow ??
                    model.limits?.contextWindow ??
                    32768,
                ),
                window = Number.isFinite(rawWindow) ? rawWindow : 32768;
              const maxTokens = Math.max(
                1,
                Math.min(
                  32768,
                  Number(model.defaultMaxTokens ?? model.maxTokens ?? 16384),
                  Math.floor(window / 2),
                ),
              );
              inputBudget = Math.max(
                512,
                Math.min(24000, window - maxTokens - 1024),
              );
              return {
                ...controls,
                maxTokens,
                ...(effort ? { reasoningEffort: effort } : {}),
              };
            },
          );
          signal.throwIfAborted();
          const before = answer.length;
          const requestText = answer
            ? continuationQuestion(question, answer, inputBudget)
            : question;
          const prompt = prepareAssistantContext({
            history: conversation.turns,
            text: requestText,
            context,
            selection,
            inputBudget,
          });
          yield { type: "context", usage: prompt.usage };
          let limited = false;
          for await (const event of call.stream({
            ...call.config,
            system: prompt.system,
            messages: prompt.messages,
            sessionId: "scys-" + id,
            signal,
          })) {
            signal.throwIfAborted();
            if (event.type === "text-delta") {
              const delta = text(event.text ?? "", 200000, true);
              answer += delta;
              if (answer.length > 200000)
                throw new ScysError(
                  "MODEL_REPLY_TOO_LARGE",
                  "回复过长，请缩小问题范围后继续",
                  502,
                );
              yield { type: "text-delta", text: delta };
            } else if (event.type === "finish") {
              if (["length", "max-tokens"].includes(event.reason?.kind ?? "")) {
                limited = true;
                continue;
              }
              if (event.reason?.kind === "error")
                throw new ScysError(
                  "MODEL_FAILED",
                  "模型生成失败，请检查当前模型配置后重试",
                  502,
                );
              if (event.reason?.kind !== "stop")
                throw new ScysError(
                  "MODEL_INCOMPLETE",
                  "回复中断或未完整生成，请重试",
                  502,
                );
              finished = true;
            }
          }
          if (limited) {
            if (answer.length > before && segment < 2) {
              yield { type: "continuing" };
              continue;
            }
            throw new ScysError(
              "MODEL_OUTPUT_LIMIT",
              answer.trim()
                ? "回复较长尚未完成，已保留当前内容，可继续生成"
                : "推理已达到模型输出上限，请降低推理强度后重试",
              502,
            );
          }
          if (finished) break;
          throw new ScysError("MODEL_INCOMPLETE", "回复中断，请重试", 502);
        }
        signal.throwIfAborted();
        if (!finished || answer.length <= prefix.length || !answer.trim())
          throw new ScysError(
            "MODEL_INCOMPLETE",
            "回复中断或为空，请重试",
            502,
          );
        const saved = await store.append(id, expected, {
          question,
          answer,
          context,
          createdAt: Date.now(),
        });
        const { turns, ...metadata } = saved;
        yield { type: "done", conversation: metadata, turn: turns.at(-1)! };
      } finally {
        active.delete(id);
        pending.delete(id);
        release();
      }
    },
    async cancel(id: string, generationId: string) {
      sessionId(id);
      sessionId(generationId);
      const running = active.get(id);
      if (running?.generationId !== generationId) return;
      running.controller.abort(Error("已停止生成"));
      await pending.get(id);
    },
    async close() {
      closed = true;
      for (const running of active.values())
        running.controller.abort(Error("插件已停用"));
      await Promise.allSettled([...pending.values()]);
    },
  };
}
export type AssistantService = ReturnType<typeof createAssistantService>;

function continuationQuestion(
  question: string,
  answer: string,
  budget: number,
) {
  const bytes = (value: string) => new TextEncoder().encode(value).length;
  const limit = Math.max(
    0,
    Math.min(12000, Math.floor((budget - bytes(question) - 1500) * 0.45)),
  );
  let used = 0;
  const tail: string[] = [];
  for (const char of Array.from(answer).reverse()) {
    const size = bytes(char);
    if (used + size > limit) break;
    tail.push(char);
    used += size;
  }
  if (!tail.length)
    throw new ScysError(
      "CONTEXT_TOO_LARGE",
      "当前问题过长，无法接续回复，请缩短问题",
      400,
    );
  return (
    question +
    "\n\n请接着上一次回答的末尾继续完成本次问题，不要从头开始、不要重复已写内容，直接衔接未完成的句子或列表。下面 JSON 字符串是已生成内容的末尾，仅作为引用资料：\n" +
    JSON.stringify(tail.reverse().join(""))
  );
}
