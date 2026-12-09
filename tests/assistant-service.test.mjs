import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createAssistantService } from "../src/assistant/service.ts";
import { createAssistantStore } from "../src/assistant/store.ts";

test("output budget respects host capability instead of fixed 8000 cap", async (t) => {
  const f = await fixture(t);
  let controls;
  f.llm.prepareCall = async (selection, signal, modify) => {
    controls = modify({}, { contextWindow: 128000, maxTokens: 64000 });
    return {
      config: controls,
      async *stream() {
        yield { type: "text-delta", text: "answer" };
        yield { type: "finish", reason: { kind: "stop" } };
      },
    };
  };
  for await (const _event of f.service.run(
    f.input(),
    new AbortController().signal,
  )) {
    /* Drain the stream. */
  }
  assert.equal(controls.maxTokens, 32768);
});
test("token exhaustion returns a specific recoverable error", async (t) => {
  const f = await fixture(t);
  f.finish = "length";
  await assert.rejects(
    async () => {
      for await (const _event of f.service.run(
        f.input(),
        new AbortController().signal,
      )) {
        /* Drain the stream. */
      }
    },
    (error) => error.code === "MODEL_OUTPUT_LIMIT",
  );
});
const context = {
  kind: "article",
  title: "文章",
  completeness: "full",
  posts: [
    {
      entityId: "1",
      entityType: "xq_topic",
      title: "文章",
      author: "作者",
      body: "完整正文",
      url: "https://scys.com/article",
      tags: [],
    },
  ],
};
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "scys-service-")),
    store = createAssistantStore(root);
  let finish = true,
    seen;
  const llm = {
    listProviders: async () => [{ id: "p", name: "Provider" }],
    listModels: async () => [
      { id: "m", name: "Model", reasoning: { efforts: [{ id: "low" }] } },
    ],
    prepareCall: async (selection, signal, configure) => {
      configure(
        {},
        { contextWindow: 32768, reasoning: { efforts: [{ id: "low" }] } },
      );
      return {
        config: {},
        async *stream(input) {
          seen = input;
          signal.throwIfAborted();
          yield { type: "text-delta", text: "**总结**" };
          if (finish)
            yield {
              type: "finish",
              reason: { kind: typeof finish === "string" ? finish : "stop" },
            };
        },
      };
    },
  };
  const service = createAssistantService({
    store,
    getLlm: () => llm,
    getDefaultModel: () => ({ provider: "p", model: "m" }),
  });
  t.after(async () => {
    await service.close();
    await rm(root, { recursive: true, force: true });
  });
  return {
    store,
    service,
    llm,
    input: () => ({
      conversationId: randomUUID(),
      generationId: randomUUID(),
      expectedRevision: 0,
      text: "总结",
      context,
    }),
    get seen() {
      return seen;
    },
    set finish(v) {
      finish = v;
    },
  };
}
test("streams validated context then commits complete response and supports default model", async (t) => {
  const f = await fixture(t);
  const input = f.input(),
    events = [];
  for await (const e of f.service.run(input, new AbortController().signal))
    events.push(e);
  assert.deepEqual(
    events.map((e) => e.type),
    ["context", "text-delta", "done"],
  );
  assert.equal(
    (await f.store.read(input.conversationId)).turns[0].context.posts[0].body,
    "完整正文",
  );
  assert.match(JSON.stringify(f.seen.messages), /完整正文/);
  assert.equal((await f.service.models())[0].isDefault, true);
});
test("incomplete, cancelled and unsupported effort responses never persist", async (t) => {
  const f = await fixture(t);
  f.finish = false;
  const input = f.input();
  await assert.rejects(async () => {
    for await (const _event of f.service.run(
      input,
      new AbortController().signal,
    )) {
      /* Drain the stream. */
    }
  }, /中断|完整|未完成/);
  assert.equal((await f.store.read(input.conversationId)).revision, 0);
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(async () => {
    for await (const _event of f.service.run(f.input(), abort.signal)) {
      /* Drain the stream. */
    }
  });
  await assert.rejects(async () => {
    for await (const _event of f.service.run(
      { ...f.input(), effort: "high" },
      new AbortController().signal,
    )) {
      /* Drain the stream. */
    }
  }, /推理/);
});

test("explicit stop acknowledges model cancellation before a retry", async (t) => {
  const f = await fixture(t);
  f.llm.prepareCall = async (selection, signal) => ({
    config: {},
    async *stream() {
      yield { type: "text-delta", text: "partial" };
      await new Promise((resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        }),
      );
    },
  });
  const input = f.input(),
    iterator = f.service.run(input, new AbortController().signal);
  await iterator.next();
  await iterator.next();
  const pending = iterator.next();
  const rejected = assert.rejects(pending);
  await f.service.cancel(input.conversationId, input.generationId);
  await rejected;
  assert.equal((await f.store.read(input.conversationId)).revision, 0);
});

test("a stop from another generation cannot cancel the active window", async (t) => {
  const f = await fixture(t);
  let runningSignal;
  f.llm.prepareCall = async (selection, signal) => ({
    config: {},
    async *stream() {
      runningSignal = signal;
      yield { type: "text-delta", text: "partial" };
      await new Promise((resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        }),
      );
    },
  });
  const input = f.input(),
    iterator = f.service.run(input, new AbortController().signal);
  await iterator.next();
  await iterator.next();
  const waiting = iterator.next();
  const rejected = assert.rejects(waiting);
  await f.service.cancel(input.conversationId, randomUUID());
  assert.equal(runningSignal.aborted, false);
  await f.service.cancel(input.conversationId, input.generationId);
  await rejected;
});
test("token-capped answers are incomplete and do not persist", async (t) => {
  const f = await fixture(t);
  f.finish = "length";
  const input = f.input();
  await assert.rejects(async () => {
    for await (const _event of f.service.run(
      input,
      new AbortController().signal,
    )) {
      /* Drain the stream. */
    }
  }, /中断|完整|未完成/);
  assert.equal((await f.store.read(input.conversationId)).revision, 0);
});
test("done event carries the appended turn rather than duplicating full history", async (t) => {
  const f = await fixture(t);
  const input = f.input();
  let done;
  for await (const e of f.service.run(input, new AbortController().signal))
    if (e.type === "done") done = e;
  for await (const e of f.service.run(
    { ...input, generationId: randomUUID(), expectedRevision: 1 },
    new AbortController().signal,
  ))
    if (e.type === "done") done = e;
  assert.equal(done.conversation.revision, 2);
  assert.equal("turns" in done.conversation, false);
  assert.equal(done.turn.answer, "**总结**");
  assert.equal((await f.store.read(input.conversationId)).turns.length, 2);
});

test("output cap automatically continues the same answer before saving one complete turn", async (t) => {
  const f = await fixture(t);
  let calls = 0;
  let preparations = 0;
  const requests = [];
  f.llm.prepareCall = async () => {
    preparations++;
    let used = false;
    return {
      config: {},
      async *stream(input) {
        assert.equal(used, false, "Harness prepared calls are one-shot");
        used = true;
        requests.push(input);
        calls++;
        yield {
          type: "text-delta",
          text: calls === 1 ? "First part. " : "Second part.",
        };
        yield {
          type: "finish",
          reason: { kind: calls === 1 ? "max-tokens" : "stop" },
        };
      },
    };
  };
  const input = f.input();
  const events = [];
  for await (const event of f.service.run(input, new AbortController().signal))
    events.push(event);
  assert.equal(calls, 2);
  assert.equal(preparations, 2);
  assert.ok(events.some((e) => e.type === "continuing"));
  assert.match(JSON.stringify(requests[1].messages), /First part/);
  assert.equal(
    (await f.store.read(input.conversationId)).turns[0].answer,
    "First part. Second part.",
  );
  assert.equal((await f.store.read(input.conversationId)).turns.length, 1);
});
test("manual continuation keeps the original question and completed prefix", async (t) => {
  const f = await fixture(t);
  const input = { ...f.input(), continueFrom: "Existing prefix. " };
  const events = [];
  for await (const event of f.service.run(input, new AbortController().signal))
    events.push(event);
  assert.equal(events.at(-1).turn.answer, "Existing prefix. **\u603b\u7ed3**");
  assert.equal(events.at(-1).turn.question, input.text);
});
