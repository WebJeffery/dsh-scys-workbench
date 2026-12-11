import assert from "node:assert/strict";
import { test } from "node:test";
import { submitKnowledgeQuestion } from "../src/client/knowledge-chat.ts";

test("bottom composer queues a grounded question in a fresh Harness session", async () => {
  let created = 0;
  const messages = [];
  const enabled = new Set();
  const enable = async (id) => { enabled.add(id); };
  const sessions = {
    async create() {
      return "new-" + ++created;
    },
    async using(sessionId, _options, run) {
      assert.ok(enabled.has(sessionId));
      return run({
        binding: {
          session: {
            async prompt(content, mode) {
              messages.push({ sessionId, content, mode });
              return { ok: true };
            },
          },
        },
      });
    },
  };
  assert.equal(await submitKnowledgeQuestion(sessions, enable, "  怎么做小红书？ "), "new-1");
  assert.equal(await submitKnowledgeQuestion(sessions, enable, "如何选题？"), "new-2");
  assert.equal(messages[0].mode, "queue");
  assert.equal(messages[0].content[0].type, "text");
  assert.equal(messages[0].content[0].text, "怎么做小红书？");
  await assert.rejects(submitKnowledgeQuestion(sessions, enable, " \n "), /输入问题/);
  assert.equal(created, 2);
});

test("a refused native prompt does not report a launched conversation", async () => {
  await assert.rejects(
    submitKnowledgeQuestion({
      create: async () => "new",
      using: async (_id, _options, run) => run({
        binding: { session: { prompt: async () => ({
          ok: false,
          error: { message: "提交被拒绝" },
        }) } },
      }),
    }, async () => {}, "如何选题？"),
    /提交被拒绝/,
  );
});
