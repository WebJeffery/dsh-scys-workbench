import assert from "node:assert/strict";
import { test } from "node:test";
import { createFeishuSetup, filterFeishuMessage } from "../src/feishu.ts";

test("scan creates a single owner-only bot routed to the knowledge preset", async () => {
  let finish;
  let request;
  let calls = 0;
  const bots = [];
  const service = createFeishuSetup({
    cwd: "/profile",
    async getModel() { return { provider: "deepseek", model: "chat" }; },
    isConfigured: async () => true,
    getConnector: () => ({
      platforms: () => ["lark"],
      list: () => bots,
      state: () => ({ kind: "running", status: "online" }),
      async provision(input) {
        calls++;
        request = input;
        input.interaction.notify({ url: "https://open.feishu.cn/page/launcher?user_code=test" });
        return new Promise((resolve) => { finish = resolve; });
      },
    }),
  });
  await Promise.all([service.start(), service.start()]);
  assert.equal(calls, 1);
  assert.equal(service.status().phase, "scan");
  assert.equal(request.admitOwner, true);
  assert.equal(request.access.dispatch.agentPreset, "scys-feishu");
  assert.equal(request.access.dispatch.model, "chat");
  assert.equal(request.access.dispatch.delivery, "followup");
  const bot = { id: "bot-1", platform: "lark", appId: "cli_abc",
    access: { ...request.access, users: ["ou_owner"] } };
  bots.push(bot);
  finish(bot);
  await new Promise(setImmediate);
  assert.equal(service.status().phase, "created");
  await service.start();
  assert.equal(calls, 1);
});

test("the knowledge bot declines group messages and leaves other bots alone", async () => {
  const next = async () => ({ kind: "handled" });
  const event = (type, agentPreset) => ({
    source: { dispatch: { agentPreset }, users: ["ou_owner"] },
    message: { chat: { ref: { type } } },
  });
  assert.equal((await filterFeishuMessage(event("group", "scys-feishu"), next)).kind, "ignored");
  assert.equal((await filterFeishuMessage(event("direct", "scys-feishu"), next)).kind, "handled");
  assert.equal((await filterFeishuMessage(event("group", "standard"), next)).kind, "handled");
});

test("cancelling a scan aborts the platform request and permits retry", async () => {
  let signal;
  const service = createFeishuSetup({
    cwd: "/profile",
    getModel: async () => ({ provider: "deepseek", model: "chat" }),
    isConfigured: async () => true,
    getConnector: () => ({
      platforms: () => ["lark"],
      list: () => [],
      async provision(input) {
        signal = input.signal;
        input.interaction.notify({ url: "https://open.feishu.cn/page/launcher?user_code=test" });
        await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
      },
    }),
  });
  await service.start();
  await new Promise(setImmediate);
  assert.equal(service.status().phase, "scan");
  assert.equal((await service.cancel()).phase, "idle");
  assert.equal(signal.aborted, true);
  await service.start();
  await new Promise(setImmediate);
  assert.equal(service.status().phase, "scan");
  await service.close();
});

test("readiness only exposes configuration links on the Feishu open platform", async () => {
  const service = createFeishuSetup({
    cwd: "/profile",
    getModel: async () => null,
    isConfigured: async () => true,
    getConnector: () => ({
      platforms: () => ["lark"],
      list: () => [{ id: "bot", platform: "lark", appId: "cli_x", access: { dispatch: { agentPreset: "scys-feishu" } } }],
      async check() {
        return { kind: "incomplete", issues: [
          { code: "unpublished", url: "https://open.feishu.cn/app/cli_x" },
          { code: "scopes", url: "https://example.invalid" },
        ] };
      },
    }),
  });
  assert.deepEqual(await service.check(new AbortController().signal), {
    kind: "incomplete",
    issues: [{ code: "unpublished", url: "https://open.feishu.cn/app/cli_x" }, { code: "scopes" }],
  });
});
