import {
  mkdir,
  readFile,
  writeFile,
  rename,
  unlink,
  chmod,
} from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import lockfile from "proper-lockfile";
import type {
  McpOAuthServerStore,
  McpOAuthState,
} from "@earendil-works/pi-mcp/oauth";
import { ScysError } from "./contracts.ts";
export function createOAuthStore(root: string, serverUrl: string) {
  const path = join(root, "oauth.json");
  let epoch = 0,
    writes: Promise<unknown> = Promise.resolve();
  async function prepare() {
    await mkdir(root, { recursive: true, mode: 0o700 });
    await chmod(root, 0o700);
  }
  function lease(): McpOAuthServerStore {
    const ownEpoch = epoch;
    return {
      async load() {
        if (ownEpoch !== epoch) return;
        try {
          const state = JSON.parse(
            await readFile(path, "utf8"),
          ) as McpOAuthState;
          return state.serverUrl === serverUrl ? state : undefined;
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
          throw new ScysError(
            "OAUTH_STORAGE",
            "授权凭据读取失败，请重新连接",
            409,
          );
        }
      },
      async save(state) {
        if (ownEpoch !== epoch)
          throw new ScysError("CANCELLED", "授权已取消", 409);
        const run = writes.then(async () => {
          if (ownEpoch !== epoch)
            throw new ScysError("CANCELLED", "授权已取消", 409);
          await prepare();
          const temp = path + "." + randomUUID();
          try {
            await writeFile(temp, JSON.stringify(state), {
              mode: 0o600,
              flag: "wx",
            });
            if (ownEpoch === epoch) await rename(temp, path);
          } finally {
            await unlink(temp).catch(() => {});
          }
        });
        writes = run.catch(() => {});
        await run;
      },
      async withRefreshLock<T>(fn: () => Promise<T>) {
        await prepare();
        const release = await lockfile.lock(root, {
          realpath: false,
          stale: 30_000,
          retries: { retries: 200, minTimeout: 50, maxTimeout: 300 },
        });
        try {
          return await fn();
        } finally {
          await release();
        }
      },
    };
  }
  async function remove() {
    epoch++;
    await writes;
    await prepare();
    const store = lease();
    await store.withRefreshLock(async () => {
      await unlink(path).catch((e) => {
        if (e.code !== "ENOENT") throw e;
      });
    });
  }
  return { lease, remove };
}
