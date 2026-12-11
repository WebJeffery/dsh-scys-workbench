import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createScysHost } from "../src/host.ts";
async function fixture(t, { reject = false, legacy = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), "scys-host-"));
  const disposers = [];
  const tools = new Map();
  const invocations = [];
  let handler,
    closed = 0,
    calls = 0;
  const service = createScysHost(root, () => ({
    connect: async () => {},
    close: async () => {
      closed++;
    },
    call: async (name, args) => {
      calls++;
      invocations.push({ name, args });
      if (name === "listMenu") return [{ menuId: "12", menuName: "AI" }];
      const post = {
        detailUrl: "https://scys.com/topic/1",
        topicDTO: {
          entityId: "9007199254740993123",
          entityType: "forum_topic",
          title: "选题案例",
          articleContent: "案例正文",
        },
      };
      if (name === "topicDetail") return post;
      return { items: args.keyword ? [post] : [], total: args.keyword ? 1 : 0 };
    },
  }));
  const owner = {
    principal: { kind: "owner" },
    signal: new AbortController().signal,
  };
  const agent = {
    ctx: { tools: {
      register(tool) {
        tools.set(tool.name, tool);
        return () => tools.delete(tool.name);
      },
    } },
  };
  service.apply({
    get: (key) => key === "agents" ? {
      get: (id) => id === "owner-session" ? agent : undefined,
    } : undefined,
    connection: {
      admit(request) {
        if (!legacy) return { rejection: 401 };
        if (request.headers.origin === "https://other.example")
          return { rejection: 403 };
        return reject ? { rejection: 401 } : { peer: owner };
      },
    },
    webServer: {
      register: (r) => {
        handler = r.handler;
        return () => {
          handler = undefined;
        };
      },
    },
    effect: (f) => {
      disposers.push(f());
    },
  });
  const server = createServer((req, res) =>
    handler
      ? handler(req, res, reject || legacy ? undefined : owner)
      : res.writeHead(404).end(),
  );
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/api/dsh-scys-workbench`;
  t.after(async () => {
    for (const d of disposers.reverse()) await d?.();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await rm(root, { recursive: true, force: true });
  });
  return {
    service,
    disposers,
    tools,
    invocations,
    get closed() {
      return closed;
    },
    get calls() {
      return calls;
    },
    request: async (path, method = "GET", body, headers) =>
      fetch(url + path, {
        method,
        headers: { "content-type": "application/json", ...headers },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
  };
}
test("host rejects unauthenticated calls before exposing status", async (t) => {
  const f = await fixture(t, { reject: true });
  assert.equal((await f.request("/status")).status, 401);
  assert.equal(f.calls, 0);
  assert.equal((await f.request("/knowledge-session", "POST", {
    sessionId: "owner-session",
  })).status, 401);
  assert.equal(f.tools.size, 0);
});
test("legacy WebServer relies on Connection to admit and authorize the owner", async (t) => {
  const legacy = await fixture(t, { legacy: true });
  assert.equal((await legacy.request("/status")).status, 200);
  assert.equal(
    (
      await legacy.request("/status", "GET", undefined, {
        origin: "https://other.example",
      })
    ).status,
    403,
  );
  const anonymous = await fixture(t, { legacy: true, reject: true });
  assert.equal((await anonymous.request("/status")).status, 401);
});
test("host accepts configuration privately, normalizes menus, resets and disposes", async (t) => {
  const f = await fixture(t);
  assert.equal((await (await f.request("/status")).json()).configured, false);
  assert.equal(
    (await f.request("/topics", "POST", { kind: "hot" })).status,
    409,
  );
  assert.equal(
    (
      await f.request("/config", "PUT", {
        config: { url: "https://scys.com/mcp?token=secret" },
      })
    ).status,
    200,
  );
  const status = await (await f.request("/status")).json();
  assert.equal(status.endpoint, "https://scys.com");
  assert.ok(!JSON.stringify(status).includes("secret"));
  assert.equal((await f.request("/connect", "POST", {})).status, 200);
  assert.deepEqual(await (await f.request("/menus")).json(), [
    { id: "12", name: "AI" },
  ]);
  assert.equal(
    (await f.request("/topics", "POST", { pageIndex: 0 })).status,
    400,
  );
  assert.equal(
    (
      await f.request(
        "/topics/detail?entityId=9007199254740993123&entityType=wrong",
      )
    ).status,
    400,
  );
  assert.equal((await f.request("/config", "DELETE")).status, 200);
  assert.equal(f.closed, 1);
  for (const d of f.disposers.splice(0).reverse()) await d?.();
  assert.equal((await f.request("/status")).status, 404);
});
test("a disconnected connect request does not hold its HTTP handler open", async () => {
  const root = await mkdtemp(join(tmpdir(), "scys-cancel-"));
  const release = {};
  let handler;
  const cleanups = [];
  const service = createScysHost(root, () => ({
    connect: () =>
      new Promise((r) => {
        release.connect = r;
      }),
    close: async () => {
      release.connect?.();
    },
    call: async () => ({}),
  }));
  service.apply({
    webServer: {
      register: (r) => {
        handler = r.handler;
        return () => {};
      },
    },
    effect: (f) => cleanups.push(f()),
  });
  const peer = {
    principal: { kind: "owner" },
    signal: new AbortController().signal,
  };
  const { Readable } = await import("node:stream");
  const { EventEmitter } = await import("node:events");
  function req(path, method = "GET", body) {
    const r = Readable.from(body ? [JSON.stringify(body)] : []);
    r.url = "/api/dsh-scys-workbench/" + path;
    r.method = method;
    r.headers = {};
    return r;
  }
  function res() {
    const r = new EventEmitter();
    r.writeHead = () => r;
    r.end = () => {};
    return r;
  }
  try {
    await handler(
      req("config", "PUT", { config: { url: "https://example.com/mcp" } }),
      res(),
      peer,
    );
    const request = req("connect", "POST"),
      response = res();
    const pending = handler(request, response, peer);
    while (!release.connect) await new Promise((r) => setImmediate(r));
    request.emit("aborted");
    const settled = await Promise.race([
      pending.then(() => true),
      new Promise((r) => setTimeout(() => r(false), 100)),
    ]);
    assert.equal(
      settled,
      true,
      "request cancellation must settle before shared initialization finishes",
    );
  } finally {
    for (const d of cleanups.reverse()) await d?.();
    await rm(root, { recursive: true, force: true });
  }
});
test("connection detection performs a real tool read each time", async (t) => {
  const f = await fixture(t);
  await f.request("/config", "PUT", {
    config: { url: "https://example.com/mcp" },
  });
  await f.request("/connect", "POST", {});
  const first = f.calls;
  await f.request("/connect", "POST", {});
  assert.equal(first, 1);
  assert.equal(f.calls, 2);
});
test("tag preferences work offline through authenticated Host and preserve conflict semantics", async (t) => {
  const f = await fixture(t);
  const initial = await (await f.request("/tag-preferences")).json();
  assert.equal(initial.revision, 0);
  const save = await f.request("/tag-preferences", "PUT", {
    ...initial,
    pinned: ["12"],
  });
  assert.equal(save.status, 200);
  assert.equal((await save.json()).revision, 1);
  assert.equal(f.calls, 0);
  const conflict = await f.request("/tag-preferences", "PUT", initial);
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error.code, "TAG_PREFERENCES_CONFLICT");
  assert.equal(
    (
      await f.request("/tag-preferences", "PUT", {
        revision: 1,
        groups: { 12: "bad" },
      })
    ).status,
    400,
  );
});

test("the native knowledge tool uses the workbench MCP and returns citeable posts", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.request("/config", "PUT", {
    config: { url: "https://scys.com/mcp" },
  })).status, 200);
  assert.equal(f.tools.size, 0);
  assert.equal((await f.request("/knowledge-session", "POST", {
    sessionId: "missing-session",
  })).status, 409);
  assert.equal((await f.request("/knowledge-session", "POST", {
    sessionId: "owner-session",
  })).status, 200);
  const definition = f.tools.get("scys_knowledge");
  assert.ok(definition);
  const exec = { signal: new AbortController().signal };
  const result = await definition.execute({ keyword: "选题", entityType: "xq_topic", entityId: "" }, exec);
  assert.equal(result.items[0].title, "选题案例");
  assert.equal(result.items[0].url, "https://scys.com/topic/1");
  assert.equal(result.items[0].entityId, "9007199254740993123");
  assert.equal(f.invocations.at(-1).args.keyword, "选题");
  const detail = await definition.execute({
    keyword: "", entityType: "forum_topic", entityId: result.items[0].entityId,
  }, exec);
  assert.equal(detail.items[0].body, "案例正文");
  assert.equal(f.invocations.at(-1).name, "topicDetail");
  await definition.execute({
    keyword: "今天有什么精华帖", entityType: "xq_topic", entityId: "",
  }, exec);
  const { args } = f.invocations.at(-1);
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  const start = Date.parse(today + "T00:00:00+08:00") / 1_000;
  assert.equal(args.isDigested, true);
  assert.equal(args.orderBy, "gmt_digested");
  assert.equal(args.gmtCreateStart, start);
  assert.equal(args.gmtCreateEnd, start + 86_399);
  assert.equal(args.keyword, undefined);
  const calls = f.calls;
  const invalid = await definition.execute({ entityType: "wrong", entityId: "1" }, exec);
  assert.equal(invalid.error.code, "INVALID_QUERY");
  assert.equal(f.calls, calls);
});
