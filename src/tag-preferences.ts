import { mkdir, readFile, writeFile, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import lockfile from "proper-lockfile";
import { ScysError } from "./contracts.ts";
import { defaultTagPreferences, parseTagPreferences } from "./tags.ts";
export function createTagPreferenceStore(root: string) {
  const path = join(root, "tag-preferences.json");
  async function read() {
    try {
      return parseTagPreferences(JSON.parse(await readFile(path, "utf8")));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT")
        return defaultTagPreferences();
      throw new ScysError(
        "TAG_PREFERENCES_CORRUPT",
        "标签设置读取失败，请检查本地配置文件",
        409,
      );
    }
  }
  async function save(value: unknown) {
    const next = parseTagPreferences(value);
    await mkdir(root, { recursive: true, mode: 0o700 });
    const release = await lockfile.lock(root, {
      realpath: false,
      lockfilePath: join(root, ".tag-preferences.lock"),
      stale: 10_000,
      retries: { retries: 10, minTimeout: 20, maxTimeout: 100 },
    });
    try {
      const current = await read();
      if (next.revision !== current.revision)
        throw new ScysError(
          "TAG_PREFERENCES_CONFLICT",
          "标签设置已在其他窗口更新，请重新载入后再保存",
          409,
        );
      const saved = { ...next, revision: current.revision + 1 };
      const temp = path + "." + randomUUID();
      try {
        await writeFile(temp, JSON.stringify(saved), {
          mode: 0o600,
          flag: "wx",
        });
        await rename(temp, path);
      } finally {
        await unlink(temp).catch(() => {});
      }
      return saved;
    } finally {
      await release();
    }
  }
  return { read, save };
}
