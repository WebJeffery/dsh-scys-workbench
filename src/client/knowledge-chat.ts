export const MAX_KNOWLEDGE_QUESTION_LENGTH = 2_000;

export interface KnowledgeSessions {
  create(): Promise<string>;
  using<T>(
    id: string,
    options: { source: "workspaceOperation" },
    run: (reference: {
      binding: {
        session: {
          prompt(
            content: { type: "text"; text: string }[],
            mode: "queue",
          ): Promise<{ ok: true } | { ok: false; error: { message: string } }>;
        };
      };
    }) => Promise<T>,
  ): Promise<T>;
}

export async function submitKnowledgeQuestion(
  sessions: KnowledgeSessions,
  enableKnowledge: (sessionId: string) => Promise<unknown>,
  input: string,
): Promise<string> {
  const question = input.trim();
  if (!question) throw new Error("请输入问题");
  if (question.length > MAX_KNOWLEDGE_QUESTION_LENGTH)
    throw new Error("问题不能超过 2000 字");

  const sessionId = await sessions.create();
  await enableKnowledge(sessionId);

  await sessions.using(
    sessionId,
    { source: "workspaceOperation" },
    async ({ binding }) => {
      const result = await binding.session.prompt(
        [{ type: "text", text: question }],
        "queue",
      );
      if (!result.ok) throw new Error(result.error.message);
    },
  );
  return sessionId;
}
