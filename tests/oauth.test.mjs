import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm, stat, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { createScysOAuth } from "../src/oauth.ts";
async function fixture(t) {
  let origin;
  const exchanges = [];
  let registrations = 0,
    delayRefresh = false,
    releaseRefresh;
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const b of req) body += b;
    res.setHeader("content-type", "application/json");
    if (req.url.includes("oauth-protected-resource"))
      return res.end(
        JSON.stringify({
          resource: origin + "/mcp",
          authorization_servers: [origin + "/oauth"],
          scopes_supported: ["mcp"],
        }),
      );
    if (req.url.includes("oauth-authorization-server"))
      return res.end(
        JSON.stringify({
          issuer: origin + "/oauth",
          authorization_endpoint: origin + "/authorize",
          token_endpoint: origin + "/token",
          registration_endpoint: origin + "/register",
          response_types_supported: ["code"],
          grant_types_supported: ["authorization_code", "refresh_token"],
          token_endpoint_auth_methods_supported: ["none"],
          code_challenge_methods_supported: ["S256"],
          scopes_supported: ["mcp"],
        }),
      );
    if (req.url === "/register") {
      registrations++;
      return res.end(
        JSON.stringify({ ...JSON.parse(body), client_id: "fixture-client" }),
      );
    }
    if (req.url === "/token") {
      const p = new URLSearchParams(body);
      exchanges.push(p);
      if (delayRefresh && p.get("grant_type") === "refresh_token")
        await new Promise((r) => {
          releaseRefresh = r;
        });
      return res.end(
        JSON.stringify({
          access_token: "fixture-access",
          refresh_token:
            p.get("grant_type") === "refresh_token"
              ? "rotated-refresh"
              : "fixture-refresh",
          token_type: "Bearer",
          expires_in: 3600,
          scope: "mcp",
        }),
      );
    }
    res.writeHead(404).end("{}");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${server.address().port}`;
  const root = await mkdtemp(join(tmpdir(), "scys-oauth-"));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await rm(root, { recursive: true, force: true });
  });
  return {
    root,
    serverUrl: origin + "/mcp",
    exchanges,
    delay() {
      delayRefresh = true;
    },
    release() {
      releaseRefresh?.();
    },
    get registrations() {
      return registrations;
    },
  };
}
async function until(fn) {
  for (let i = 0; i < 100; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail("authorization did not settle");
}
test("OAuth performs DCR + S256, deduplicates sign-in, and accepts only matching callback state", async (t) => {
  const f = await fixture(t);
  let verified = 0;
  const oauth = createScysOAuth(f.root, {
    serverUrl: f.serverUrl,
    onAuthorized: async () => {
      verified++;
    },
  });
  t.after(() => oauth.dispose());
  const [a, b] = await Promise.all([oauth.start(), oauth.start()]);
  assert.equal(a.authorizationUrl, b.authorizationUrl);
  assert.equal(f.registrations, 1);
  const url = new URL(a.authorizationUrl);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("scope"), "mcp");
  assert.equal(oauth.status().state, "waiting");
  const callback = new URL(url.searchParams.get("redirect_uri"));
  callback.searchParams.set("code", "fixture-code");
  callback.searchParams.set("state", "wrong");
  assert.equal((await fetch(callback)).status, 400);
  assert.equal(f.exchanges.length, 0);
  callback.searchParams.set("state", url.searchParams.get("state"));
  assert.equal((await fetch(callback)).status, 200);
  await until(() => oauth.status().state === "connected");
  assert.equal(verified, 1);
  assert.equal(f.exchanges.length, 1);
  assert.equal(
    createHash("sha256")
      .update(f.exchanges[0].get("code_verifier"))
      .digest("base64url"),
    url.searchParams.get("code_challenge"),
  );
  assert.equal((await stat(join(f.root, "oauth.json"))).mode & 0o777, 0o600);
  assert.ok(!JSON.stringify(oauth.status()).includes("fixture-access"));
  const again = await oauth.start();
  assert.equal(again.state, "connected");
  assert.equal(f.registrations, 1);
});
test("cancel closes callback, removes transient verifier, and does not verify a connection", async (t) => {
  const f = await fixture(t);
  let verified = 0;
  const oauth = createScysOAuth(f.root, {
    serverUrl: f.serverUrl,
    onAuthorized: async () => {
      verified++;
    },
  });
  t.after(() => oauth.dispose());
  const a = await oauth.start();
  const url = new URL(a.authorizationUrl);
  await oauth.cancel();
  assert.equal(oauth.status().state, "cancelled");
  assert.equal(verified, 0);
  await assert.rejects(fetch(url.searchParams.get("redirect_uri")));
  const state = JSON.parse(await readFile(join(f.root, "oauth.json"), "utf8"));
  assert.equal(state.codeVerifier, undefined);
  assert.equal(state.oauthState, undefined);
});
test("OAuth tokens refresh through transport provider without another browser sign-in", async (t) => {
  const f = await fixture(t);
  const oauth = createScysOAuth(f.root, {
    serverUrl: f.serverUrl,
    onAuthorized: async () => {},
  });
  t.after(() => oauth.dispose());
  const a = await oauth.start();
  const u = new URL(a.authorizationUrl),
    cb = new URL(u.searchParams.get("redirect_uri"));
  cb.searchParams.set("code", "fixture-code");
  cb.searchParams.set("state", u.searchParams.get("state"));
  await fetch(cb);
  await until(() => oauth.status().state === "connected");
  const provider = oauth.authProvider();
  assert.equal(await provider.token(), "fixture-access");
  await provider.onUnauthorized({
    response: new Response("", { status: 401 }),
    serverUrl: new URL(f.serverUrl),
    fetch,
    token: "fixture-access",
  });
  assert.ok(f.exchanges.some((p) => p.get("grant_type") === "refresh_token"));
  assert.equal(f.registrations, 1);
  await oauth.remove();
  assert.equal(await provider.token(), undefined);
});

test("cancelling an in-flight reconnect preserves a refresh token rotated by the server", async (t) => {
  const f = await fixture(t);
  let requireSignIn = false;
  const oauth = createScysOAuth(f.root, {
    serverUrl: f.serverUrl,
    onAuthorized: async () => {
      if (requireSignIn) {
        const e = new Error("requires authorization");
        e.name = "McpOAuthAuthorizationRequiredError";
        throw e;
      }
    },
  });
  t.after(() => oauth.dispose());
  const a = await oauth.start();
  const u = new URL(a.authorizationUrl),
    cb = new URL(u.searchParams.get("redirect_uri"));
  cb.searchParams.set("code", "fixture-code");
  cb.searchParams.set("state", u.searchParams.get("state"));
  await fetch(cb);
  await until(() => oauth.status().state === "connected");
  requireSignIn = true;
  f.delay();
  const reconnect = oauth.start().catch(() => {});
  await until(() =>
    f.exchanges.some((p) => p.get("grant_type") === "refresh_token"),
  );
  const cancellation = oauth.cancel();
  await new Promise((r) => setTimeout(r, 20));
  f.release();
  await cancellation;
  await reconnect;
  await until(
    async () =>
      JSON.parse(await readFile(join(f.root, "oauth.json"), "utf8")).tokens
        .refresh_token === "rotated-refresh",
  );
});
test("existing grant verification network failures do not create another browser sign-in", async (t) => {
  const f = await fixture(t);
  let fail = false;
  const oauth = createScysOAuth(f.root, {
    serverUrl: f.serverUrl,
    onAuthorized: async () => {
      if (fail) throw new TypeError("network unavailable");
    },
  });
  t.after(() => oauth.dispose());
  const a = await oauth.start();
  const u = new URL(a.authorizationUrl),
    cb = new URL(u.searchParams.get("redirect_uri"));
  cb.searchParams.set("code", "fixture-code");
  cb.searchParams.set("state", u.searchParams.get("state"));
  await fetch(cb);
  await until(() => oauth.status().state === "connected");
  fail = true;
  await assert.rejects(() => oauth.start());
  assert.equal(oauth.status().state, "error");
  assert.equal(f.registrations, 1);
  assert.equal(f.exchanges.length, 1);
});
