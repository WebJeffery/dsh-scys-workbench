import type { ModelSelection } from "./assistant/service.ts";
import { record, ScysError } from "./contracts.ts";
import { SCYS_KNOWLEDGE_TOOL } from "./plugin.ts";

export const FEISHU_PRESET = "scys-feishu";
export const FEISHU_BOT_LABEL = "生财知识库";

type Dispatch = {
  agentPreset: string;
  provider: string;
  model: string;
  cwd: string;
  delivery: "followup";
  restrict: { allow: string[] };
  prompt: string;
};
type Bot = {
  id: string;
  platform: string;
  appId: string;
  access: { dispatch?: { agentPreset: string } };
};
export interface FeishuConnector {
  platforms(): string[];
  list(): Bot[];
  state(id: string): { kind: string; status?: string | number };
  check?(id: string, signal: AbortSignal): Promise<{
    kind: string;
    issues?: { code: string; url?: string }[];
  }>;
  provision(request: {
    platform: "lark";
    label: string;
    options: { platform: "feishu"; callbacks: false; cardStreaming: false };
    admitOwner: true;
    access: { chats: string[]; users: string[]; writable: true; dispatch: Dispatch };
    signal: AbortSignal;
    interaction: {
      notify(notice: { url?: string }): void;
      prompt(): Promise<never>;
    };
  }): Promise<Bot>;
}
export type FeishuStatus =
  | { phase: "unavailable" | "idle" | "starting" }
  | { phase: "scan"; url: string }
  | { phase: "created"; state: string; status?: string | number; url: string }
  | { phase: "error"; message: string };

export type FeishuReadiness = {
  kind: string;
  issues: { code: string; url?: string }[];
};

type ImOutcome =
  | { kind: "ignored"; reason?: string }
  | { kind: "handled"; by?: string };
export function filterFeishuMessage(
  event: {
    source: { dispatch?: { agentPreset: string }; users?: string[] };
    message: { chat: { ref: { type: string } } };
  },
  next: () => Promise<ImOutcome>,
): Promise<ImOutcome> {
  if (
    event.source.dispatch?.agentPreset === FEISHU_PRESET &&
    (event.message.chat.ref.type !== "direct" || !event.source.users?.length)
  )
    return Promise.resolve({ kind: "ignored", reason: "scys-feishu: personal direct messages only" });
  return next();
}

export function createFeishuSetup(options: {
  cwd: string;
  getConnector(): FeishuConnector | undefined;
  getModel(): Promise<ModelSelection | null | undefined>;
  isConfigured(): Promise<boolean>;
}) {
  let snapshot: FeishuStatus = { phase: "idle" };
  let pending: { abort: AbortController; done: Promise<void> } | undefined;
  let closed = false;

  function managedBot(connector: FeishuConnector) {
    return connector.list().find((item) =>
      item.platform === "lark" && item.access.dispatch?.agentPreset === FEISHU_PRESET,
    );
  }

  function status(): FeishuStatus {
    const connector = options.getConnector();
    if (!connector?.platforms().includes("lark")) return { phase: "unavailable" };
    const bot = managedBot(connector);
    if (!bot) return snapshot;
    const { kind, status } = connector.state(bot.id);
    const url = new URL("https://applink.feishu.cn/client/bot/open");
    url.searchParams.set("appId", bot.appId);
    return { phase: "created", state: kind, status, url: url.href };
  }

  async function provision(connector: FeishuConnector, abort: AbortController) {
    const { signal } = abort;
    try {
      if (!(await options.isConfigured()))
        throw new ScysError("NOT_CONFIGURED", "请先连接生财账号", 409);
      const model = await options.getModel();
      signal.throwIfAborted();
      if (!model?.provider || !model.model)
        throw new ScysError("MODEL_REQUIRED", "请先在 Harness 中配置默认模型", 409);
      await connector.provision({
        platform: "lark",
        label: FEISHU_BOT_LABEL,
        options: { platform: "feishu", callbacks: false, cardStreaming: false },
        admitOwner: true,
        access: {
          chats: [],
          users: [],
          writable: true,
          dispatch: {
            agentPreset: FEISHU_PRESET,
            provider: model.provider,
            model: model.model,
            cwd: options.cwd,
            delivery: "followup",
            restrict: { allow: [SCYS_KNOWLEDGE_TOOL, "im_reply"] },
            prompt: "先用 scys_knowledge 检索生财资料，再用 im_reply 回复当前收到的消息。请引用实际查到的原文链接。只调用 im_reply 一次，回复成功后结束本轮。检索失败或没有可信资料时如实告诉提问者。",
          },
        },
        signal,
        interaction: {
          notify({ url }) {
            if (signal.aborted || !url || !URL.canParse(url)) return;
            const parsed = new URL(url);
            if (parsed.origin === "https://open.feishu.cn" && parsed.pathname === "/page/launcher")
              snapshot = { phase: "scan", url };
          },
          prompt: async () => {
            throw new Error("当前流程只支持飞书扫码确认");
          },
        },
      });
      snapshot = { phase: "idle" };
    } catch (error) {
      if (signal.aborted) {
        snapshot = { phase: "idle" };
      } else {
        const code = record(error).code;
        snapshot = {
          phase: "error",
          message: error instanceof ScysError ? error.message
            : code === "expired" ? "二维码已过期，请重新扫码"
            : code === "denied" ? "扫码创建已取消"
            : "飞书机器人创建失败，请重新扫码或在 Harness 的机器人页面检查配置",
        };
      }
    }
  }

  async function start(): Promise<FeishuStatus> {
    const connector = options.getConnector();
    const current = status();
    if (closed || !connector || current.phase === "unavailable" || current.phase === "created" || pending)
      return current;
    snapshot = { phase: "starting" };
    const abort = new AbortController();
    pending = { abort, done: provision(connector, abort).finally(() => { pending = undefined; }) };
    return snapshot;
  }

  async function cancel(): Promise<FeishuStatus> {
    const current = pending;
    current?.abort.abort();
    await current?.done;
    return status();
  }

  async function check(signal: AbortSignal): Promise<FeishuReadiness> {
    const connector = options.getConnector();
    const bot = connector && managedBot(connector);
    if (!bot || !connector?.check)
      throw new ScysError("FEISHU_UNAVAILABLE", "当前没有可检查的飞书机器人", 409);
    const result = await connector.check(bot.id, signal);
    return {
      kind: result.kind,
      issues: (result.issues ?? []).map(({ code, url }) => ({
        code,
        ...(url && URL.canParse(url) && new URL(url).origin === "https://open.feishu.cn" ? { url } : {}),
      })),
    };
  }

  return {
    start, status, cancel, check,
    async close() {
      closed = true;
      await cancel();
    },
  };
}
