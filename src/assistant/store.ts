import {
  mkdir,
  readFile,
  writeFile,
  rename,
  unlink,
  readdir,
} from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import lockfile from "proper-lockfile";
import { ScysError, record } from "../contracts.ts";
import {
  sessionId,
  revision,
  text,
  parseContext,
  parsePreferences,
} from "./contracts.ts";
import type {
  AssistantTurn,
  AssistantConversation,
  AssistantPreferences,
} from "./contracts.ts";
export function createAssistantStore(root: string) {
  const dir = join(root, "assistant");
  async function readJson(path: string) {
    try {
      return JSON.parse(await readFile(path, "utf8"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new ScysError(
        "ASSISTANT_STORE_CORRUPT",
        "助手记录读取失败，请检查本地文件",
        409,
      );
    }
  }
  async function locked<T>(key: string, run: () => Promise<T>) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const release = await lockfile.lock(dir, {
      realpath: false,
      lockfilePath: join(dir, "." + key + ".lock"),
      stale: 10000,
      retries: { retries: 15, minTimeout: 20, maxTimeout: 100 },
    });
    try {
      return await run();
    } finally {
      await release();
    }
  }
  async function write(path: string, value: unknown) {
    const tmp = path + "." + randomUUID();
    try {
      await writeFile(tmp, JSON.stringify(value), { mode: 0o600, flag: "wx" });
      await rename(tmp, path);
    } finally {
      await unlink(tmp).catch(() => {});
    }
  }
  async function read(id: string): Promise<AssistantConversation> {
    sessionId(id);
    const raw = await readJson(join(dir, id + ".json"));
    if (!raw)
      return { id, title: "新对话", turns: [], updatedAt: 0, revision: 0 };
    try {
      const v = record(raw);
      if (v.id !== id || !Array.isArray(v.turns)) throw Error();
      return {
        id,
        title: text(v.title, 500),
        updatedAt: Number(v.updatedAt),
        revision: revision(v.revision),
        turns: v.turns.map((raw) => {
          const t = record(raw);
          return {
            question: text(t.question, 20000),
            answer: text(t.answer, 200000),
            context: parseContext(t.context),
            createdAt: Number(t.createdAt),
          };
        }),
      };
    } catch {
      throw new ScysError(
        "ASSISTANT_STORE_CORRUPT",
        "对话记录损坏，未覆盖原文件",
        409,
      );
    }
  }
  async function preferences(): Promise<AssistantPreferences> {
    const raw = await readJson(join(dir, "preferences.json"));
    return raw === null ? { width: 0.36, model: null } : parsePreferences(raw);
  }
  return {
    read,
    preferences,
    async list() {
      let files: string[];
      try {
        files = await readdir(dir);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw e;
      }
      const rows = [];
      for (const file of files) {
        if (!/^[a-f0-9-]{36}\.json$/i.test(file)) continue;
        const { turns, ...meta } = await read(file.slice(0, -5));
        rows.push({ ...meta, count: turns.length });
      }
      return rows.sort((a, b) => b.updatedAt - a.updatedAt);
    },
    async append(id: string, expectedRevision: number, turn: AssistantTurn) {
      sessionId(id);
      revision(expectedRevision);
      const validated = {
        question: text(turn.question, 20000),
        answer: text(turn.answer, 200000),
        context: parseContext(turn.context),
        createdAt: Date.now(),
      };
      return locked(id, async () => {
        const current = await read(id);
        if (current.revision !== expectedRevision)
          throw new ScysError(
            "ASSISTANT_CONFLICT",
            "对话已在其他窗口更新，请从历史重新打开",
            409,
          );
        const saved = {
          ...current,
          title: current.revision
            ? current.title
            : validated.question.slice(0, 80),
          turns: [...current.turns, validated],
          updatedAt: Date.now(),
          revision: current.revision + 1,
        };
        await write(join(dir, id + ".json"), saved);
        return saved;
      });
    },
    async savePreferences(patch: Partial<AssistantPreferences>) {
      return locked("preferences", async () => {
        const next = parsePreferences({ ...(await preferences()), ...patch });
        await write(join(dir, "preferences.json"), next);
        return next;
      });
    },
  };
}
export type AssistantStore = ReturnType<typeof createAssistantStore>;
