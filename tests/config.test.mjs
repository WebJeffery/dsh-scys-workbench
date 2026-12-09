import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  parseRemoteConfig,
  createConfigStore,
  publicError,
  publicEndpoint,
} from "../src/config.ts";
test("official config accepted; executable and ambiguous config rejected", () => {
  assert.deepEqual(
    parseRemoteConfig({
      mcpServers: {
        scys: {
          url: "https://scys.com/mcp?token=secret",
          headers: { Authorization: "Bearer secret" },
        },
      },
    }),
    {
      url: "https://scys.com/mcp?token=secret",
      headers: { Authorization: "Bearer secret" },
    },
  );
  for (const v of [
    { url: "http://scys.com" },
    { command: "npx", url: "https://scys.com" },
    { mcpServers: { a: {}, b: {} } },
    { url: "https://scys.com", headers: { A: 2 } },
    { url: "https://scys.com", oauth: {} },
    { url: "https://scys.com", headers: { Authorization: "bad\r\nheader" } },
    { url: "https://scys.com", type: "sse" },
  ])
    assert.throws(() => parseRemoteConfig(v));
});
test("configuration persists privately without cross-root state and errors disclose no secrets", async () => {
  const root = await mkdtemp(join(tmpdir(), "scys-config-"));
  try {
    const a = createConfigStore(join(root, "a")),
      b = createConfigStore(join(root, "b"));
    await a.save({
      url: "https://scys.com/path?token=secret",
      headers: { Authorization: "Bearer very-secret" },
    });
    assert.equal(await b.read(), null);
    assert.equal((await a.read()).headers.Authorization, "Bearer very-secret");
    assert.equal(
      (await stat(join(root, "a", "connection.json"))).mode & 0o777,
      0o600,
    );
    assert.equal(publicEndpoint((await a.read()).url), "https://scys.com");
    assert.ok(
      !JSON.stringify(
        publicError(
          new Error("very-secret secret https://scys.com/path?token=secret"),
        ),
      ).includes("secret"),
    );
    await a.remove();
    assert.equal(await a.read(), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("OAuth markers cannot send saved tokens to another server or mix bearer headers", () => {
  assert.deepEqual(
    parseRemoteConfig({
      url: "https://mcp.scys.com/shengcai-web/mcp",
      headers: {},
      auth: "oauth",
    }),
    {
      url: "https://mcp.scys.com/shengcai-web/mcp",
      headers: {},
      auth: "oauth",
    },
  );
  assert.throws(() =>
    parseRemoteConfig({ url: "https://example.com/mcp", auth: "oauth" }),
  );
  assert.throws(() =>
    parseRemoteConfig({
      url: "https://mcp.scys.com/shengcai-web/mcp",
      auth: "oauth",
      headers: { Authorization: "Bearer arbitrary" },
    }),
  );
});
