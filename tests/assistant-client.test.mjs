import { test } from "node:test";
import assert from "node:assert/strict";
import { createAssistantApi } from "../src/client/assistant/api.ts";
test("NDJSON parser handles split UTF8 and requires persisted completion", async () => {
  const bytes = new TextEncoder().encode(
    JSON.stringify({ type: "text-delta", text: "中文" }) +
      "\n" +
      JSON.stringify({ type: "done", conversation: { id: "id" } }) +
      "\n",
  );
  const api = createAssistantApi(
    async () =>
      new Response(
        new ReadableStream({
          start(c) {
            for (const byte of bytes) c.enqueue(new Uint8Array([byte]));
            c.close();
          },
        }),
      ),
  );
  const events = [];
  for await (const e of api.discuss({}, new AbortController().signal))
    events.push(e);
  assert.equal(events[0].text, "中文");
  assert.equal(events[1].type, "done");
  const bad = createAssistantApi(
    async () => new Response('{"type":"text-delta","text":"partial"}\n'),
  );
  await assert.rejects(async () => {
    for await (const _e of bad.discuss({}, new AbortController().signal)) {
      /* Drain the stream. */
    }
  }, /中断/);
  const failed = createAssistantApi(
    async () => new Response('{"type":"error","message":"失败"}\n'),
  );
  await assert.rejects(async () => {
    for await (const _e of failed.discuss({}, new AbortController().signal)) {
      /* Drain the stream. */
    }
  }, /失败/);
});
