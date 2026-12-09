import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { createScysHost } from "../src/host.ts";
test("assistant routes enforce authorization and stream independently of MCP configuration", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "scys-ai-http-"));
  let handler,
    reject = true,
    calls = 0;
  const cleanups = [];
  createScysHost(root).apply({
    get: (key) =>
      key === "agentDefaultModel"
        ? { currentSelection: () => ({ provider: "p", model: "m" }) }
        : key === "llm"
          ? {
              listProviders: async () => [{ id: "p" }],
              listModels: async () => [{ id: "m" }],
              prepareCall: async () => ({
                config: {},
                async *stream() {
                  calls++;
                  yield { type: "text-delta", text: "已连接模型" };
                  yield { type: "finish", reason: { kind: "stop" } };
                },
              }),
            }
          : undefined,
    webServer: {
      register: (r) => {
        handler = r.handler;
        return () => {
          handler = null;
        };
      },
    },
    effect: (f) => cleanups.push(f()),
  });
  const server = createServer((req, res) =>
    handler?.(
      req,
      res,
      reject
        ? undefined
        : {
            principal: { kind: "owner" },
            signal: new AbortController().signal,
          },
    ),
  );
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    for (const d of cleanups.reverse()) await d?.();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await rm(root, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${server.address().port}/api/dsh-scys-workbench/assistant`,
    req = (path, body) =>
      fetch(url + path, {
        method: body ? "POST" : "GET",
        headers: { "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
  assert.equal((await req("/models")).status, 401);
  assert.equal(calls, 0);
  reject = false;
  assert.equal((await (await req("/models")).json())[0].id, "m");
  const conversationId = randomUUID();
  const response = await req("/discuss", {
    conversationId,
    generationId: randomUUID(),
    expectedRevision: 0,
    text: "总结",
    context: {
      kind: "feed",
      title: "当前页",
      completeness: "summary",
      posts: [],
    },
  });
  assert.equal(response.status, 200);
  const events = (await response.text()).trim().split("\n").map(JSON.parse);
  assert.deepEqual(
    events.map((e) => e.type),
    ["context", "text-delta", "done"],
  );
  assert.equal(
    (await (await req("/conversations/" + conversationId)).json()).turns.length,
    1,
  );
  assert.equal(calls, 1);
  assert.equal(
    (
      await req("/discuss", {
        conversationId,
        generationId: randomUUID(),
        expectedRevision: 0,
        text: "总结",
        context: {
          kind: "feed",
          title: "当前页",
          completeness: "summary",
          posts: [],
        },
      })
    ).status,
    409,
  );
  assert.equal((await req("/conversations/invalid")).status, 400);
});
