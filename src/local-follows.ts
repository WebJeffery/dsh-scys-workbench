import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import lockfile from "proper-lockfile";
import { authorKey, sameAuthor } from "./authors.ts";
import {
  record,
  safeUrl,
  ScysError,
  text,
  type LocalAuthor,
  type LocalFollows,
} from "./contracts.ts";
import { parseAuthorRef } from "./query.ts";

function parseLocalAuthor(value: unknown): LocalAuthor {
  const data = record(value);
  const ref = parseAuthorRef(data.ref);
  const name = text(data.name).trim();
  if (!name || name.length > 256)
    throw new ScysError("INVALID_QUERY", "作者昵称无效");
  const groupNumber =
    "xqGroupNumber" in ref
      ? ref.xqGroupNumber
      : text(data.groupNumber) || undefined;
  if (groupNumber && !/^[1-9]\d{0,39}$/.test(groupNumber))
    throw new ScysError("INVALID_QUERY", "作者星球编号无效");
  return { ref, groupNumber, name, avatar: safeUrl(data.avatar) };
}

export function createFollowStore(root: string, identity: unknown) {
  const user = record(identity);
  const groupNumber = text(user.xqGroupNumber);
  const id = text(user.unionUserId);
  if (!/^[1-9]\d{0,39}$/.test(id) && !/^[1-9]\d{0,39}$/.test(groupNumber))
    throw new ScysError(
      "MISSING_ACCOUNT",
      "无法识别生财账号，暂时无法读取工作台关注",
      409,
    );
  const owner: LocalFollows["owner"] = {
    ref: parseAuthorRef(
      /^[1-9]\d{0,39}$/.test(id)
        ? { unionUserId: id }
        : { xqGroupNumber: groupNumber },
    ),
    groupNumber: groupNumber || undefined,
  };
  const dir = join(root, "local-follows");
  const file = join(dir, authorKey(owner) + ".json");

  async function read(): Promise<LocalFollows> {
    try {
      const authors = JSON.parse(await readFile(file, "utf8"));
      if (!Array.isArray(authors)) throw new Error();
      return { owner, authors: authors.map(parseLocalAuthor) };
    } catch (e) {
      if (record(e).code === "ENOENT") return { owner, authors: [] };
      throw new ScysError(
        "LOCAL_FOLLOWS_INVALID",
        "读取工作台关注失败，已保留原文件",
        409,
      );
    }
  }

  async function update(
    input: unknown,
    signal: AbortSignal,
  ): Promise<LocalFollows> {
    const { author, following, account } = record(input);
    if (account !== authorKey(owner))
      throw new ScysError(
        "ACCOUNT_CHANGED",
        "生财账号已切换，请刷新后重试",
        409,
      );
    const target = parseLocalAuthor(author);
    if (typeof following !== "boolean" || sameAuthor(owner, target))
      throw new ScysError("INVALID_QUERY", "关注对象或操作无效");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const release = await lockfile.lock(file, {
      realpath: false,
      retries: { retries: 10, minTimeout: 20, maxTimeout: 100 },
    });
    try {
      const current = await read();
      const authors = current.authors.filter((a) => !sameAuthor(a, target));
      if (following) authors.unshift(target);
      const temp = file + "." + randomUUID();
      try {
        await writeFile(temp, JSON.stringify(authors), {
          mode: 0o600,
          flag: "wx",
          signal,
        });
        signal.throwIfAborted();
        await rename(temp, file);
      } finally {
        await unlink(temp).catch(() => {});
      }
      return { owner, authors };
    } finally {
      await release();
    }
  }
  return { read, update };
}
