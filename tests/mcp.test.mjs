import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createScysClient } from "../src/mcp.ts";
async function fixture(t, opts = {}) {
  const calls = [];
  const server = createServer(async (req, res) => {
    if (opts.httpStatus) {
      res.writeHead(opts.httpStatus).end("private-secret");
      return;
    }
    if (opts.redirect) {
      res.writeHead(302, { location: "/do-not-follow" }).end();
      calls.push({ method: "redirect" });
      return;
    }
    if (req.method === "DELETE") {
      res.writeHead(200).end();
      return;
    }
    let body = "";
    for await (const b of req) body += b;
    const m = JSON.parse(body);
    calls.push(m);
    if (!("id" in m)) {
      res.writeHead(202).end();
      return;
    }
    let result;
    if (m.method === "initialize")
      result = {
        protocolVersion: "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "fixture", version: "1" },
      };
    else if (m.method === "tools/list")
      result = {
        tools: (opts.missing
          ? ["listMenu"]
          : ["listMenu", "searchTopic", "topicDetail"]
        ).map((name) => ({ name, inputSchema: { type: "object" } })),
      };
    else {
      if (opts.rpcRate) {
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(
            JSON.stringify({
              jsonrpc: "2.0",
              id: m.id,
              error: {
                code: -32000,
                message: "private-secret",
                data: { code: "MCP_RATE_LIMITED", retryAfterSeconds: 9 },
              },
            }),
          );
        return;
      }
      if (m.params.name === "topicDetail" && opts.delay) {
        await new Promise((r) => setTimeout(r, 150));
      }
      result = opts.structured
        ? { structuredContent: { items: ["structured"] }, content: [] }
        : opts.error
          ? {
              isError: true,
              structuredContent: {
                code: "MCP_RATE_LIMITED",
                retryAfterSeconds: 7,
              },
              content: [],
            }
          : { content: [{ type: "text", text: '{"items":[]}' }] };
    }
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { url: `http://127.0.0.1:${server.address().port}/mcp`, calls };
}
test("real HTTP protocol initializes, discovers tools and parses text JSON", async (t) => {
  const f = await fixture(t),
    client = createScysClient({ url: f.url, headers: {} });
  t.after(() => client.close());
  await client.connect();
  assert.deepEqual(await client.call("listMenu", {}), { items: [] });
  assert.deepEqual(
    f.calls.slice(0, 3).map((m) => m.method),
    ["initialize", "notifications/initialized", "tools/list"],
  );
  await assert.rejects(() => client.call("topicLike", {}));
});
test("missing required tools never reports connected", async (t) => {
  const f = await fixture(t, { missing: true }),
    c = createScysClient({ url: f.url, headers: {} });
  t.after(() => c.close());
  await assert.rejects(() => c.connect(), /工具/);
});
test("rate limit preserves server-provided delay", async (t) => {
  const f = await fixture(t, { error: true }),
    c = createScysClient({ url: f.url, headers: {} });
  t.after(() => c.close());
  await c.connect();
  await assert.rejects(
    () => c.call("listMenu", {}),
    (e) => e.code === "MCP_RATE_LIMITED" && e.retryAfterSeconds === 7,
  );
});
test("cancellation and disposal prevent stale results", async (t) => {
  const f = await fixture(t, { delay: true }),
    c = createScysClient({ url: f.url, headers: {} });
  await c.connect();
  const a = new AbortController();
  const p = c.call("topicDetail", {}, a.signal);
  a.abort();
  await assert.rejects(() => p);
  await c.close();
  await assert.rejects(() => c.call("listMenu", {}));
});

test("structured tool responses do not require redundant text", async (t) => {
  const f = await fixture(t, { structured: true }),
    c = createScysClient({ url: f.url, headers: {} });
  t.after(() => c.close());
  await c.connect();
  assert.deepEqual(await c.call("listMenu", {}), { items: ["structured"] });
});
test("JSON-RPC rate error preserves retryAfterSeconds without exposing messages", async (t) => {
  const f = await fixture(t, { rpcRate: true }),
    c = createScysClient({ url: f.url, headers: {} });
  t.after(() => c.close());
  await c.connect();
  await assert.rejects(
    () => c.call("listMenu", {}),
    (e) =>
      e.code === "MCP_RATE_LIMITED" &&
      e.retryAfterSeconds === 9 &&
      !e.message.includes("secret"),
  );
});
test("HTTP auth failures propagate classified status", async (t) => {
  const f = await fixture(t, { httpStatus: 401 }),
    c = createScysClient({
      url: f.url,
      headers: { Authorization: "Bearer secret" },
    });
  t.after(() => c.close());
  await assert.rejects(
    () => c.connect(),
    (e) => e.status === 401,
  );
});
test("redirects are never followed with user authentication headers", async (t) => {
  const f = await fixture(t, { redirect: true }),
    c = createScysClient({
      url: f.url,
      headers: { Authorization: "Bearer secret" },
    });
  t.after(() => c.close());
  await assert.rejects(() => c.connect());
  assert.equal(f.calls.length, 1);
});

test("profile support is optional for servers that can already list posts", async (t) => {
  const f = await fixture(t);
  const client = createScysClient({ url: f.url, headers: {} });
  t.after(() => client.close());
  await client.connect();
  await assert.rejects(client.call("getProfileInfo", { unionUserId: "123" }), { code: "MISSING_TOOLS" });
  assert.deepEqual(await client.call("searchTopic", { targetUserId: "123" }), { items: [] });
});
