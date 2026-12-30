import { describe, expect, it } from "vitest";
import { BrfManagerApiError, BrfManagerClient, parseMcpResponseBody } from "../src/api/client.js";
import { BrfManagerAuthError, BrfManagerLoginError } from "../src/auth/errors.js";
import { LoginService } from "../src/auth/loginService.js";
import { SessionStore } from "../src/auth/sessionStore.js";
import { HttpClient } from "../src/http.js";
import { stripControlChars } from "../src/sanitize.js";
import { createMockFetch, jsonResponse, makeJwt, mcpToolOk, sseResponse, withTempDir } from "./helpers.js";

describe("BrfManagerClient", () => {
  it("initializes MCP session, propagates Mcp-Session-Id, parses SSE, and strips control chars", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      await store.save({ accessToken: makeJwt({ sub: "u-1" }) });

      const { fetch, calls } = createMockFetch((call) => {
        const body = JSON.parse(call.body!) as { id: number; method: string };
        if (body.method === "initialize") {
          return jsonResponse({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-03-26" } }, 200, {
            "Mcp-Session-Id": "sess-abc",
          });
        }
        return sseResponse([mcpToolOk(body.id, { cooperatives: [{ id: "c1", name: "Brf \u001b[31mTest" }] })]);
      });

      const http = new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch });
      const client = new BrfManagerClient(http, store);
      const result = await client.callTool<{ cooperatives: { id: string; name: string }[] }>("search_cooperatives");

      expect(result.cooperatives[0]?.name).toBe("Brf [31mTest");
      expect(calls).toHaveLength(2);
      expect(calls[1]?.headers.get("mcp-session-id")).toBe("sess-abc");
      expect(calls[1]?.headers.get("authorization")).toMatch(/^Bearer /);
    });
  });

  it("refreshes the token automatically on 401 and retries", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      const oldToken = makeJwt({ sub: "u-1", jti: "old" });
      const newToken = makeJwt({ sub: "u-1", jti: "new" });
      await store.save({ accessToken: oldToken, refreshToken: "rt-1", clientId: "cid-1" });

      let mcpCalls = 0;
      const { fetch } = createMockFetch((call) => {
        if (call.url.includes("/.well-known/oauth-authorization-server")) {
          return jsonResponse({
            issuer: "https://auth.example.test",
            authorization_endpoint: "https://auth.example.test/oauth/authorize",
            token_endpoint: "https://auth.example.test/oauth/token",
          });
        }
        if (call.url.includes("/oauth/token")) {
          return jsonResponse({ access_token: newToken, refresh_token: "rt-2", expires_in: 3600 });
        }
        mcpCalls++;
        const auth = call.headers.get("authorization");
        if (auth === `Bearer ${oldToken}`) {
          return jsonResponse({ error: "unauthorized" }, 401);
        }
        const body = JSON.parse(call.body!) as { id: number; method: string };
        if (body.method === "initialize") {
          return jsonResponse({ jsonrpc: "2.0", id: body.id, result: {} });
        }
        return jsonResponse(mcpToolOk(body.id, { ok: true }));
      });

      const http = new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch });
      const login = new LoginService("https://auth.example.test", store, fetch);
      const client = new BrfManagerClient(http, store, login);

      const res = await client.callTool<{ ok: boolean }>("get_connection_status");
      expect(res.ok).toBe(true);
      expect(mcpCalls).toBe(3); // 1st 401 + initialize retry + tools/call
      expect((await store.get())?.accessToken).toBe(newToken);
    });
  });

  it("throws BrfManagerAuthError when not logged in or 401 without refresh token", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      const { fetch } = createMockFetch(() => jsonResponse({ error: "unauthorized" }, 401));
      const http = new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch });
      const client = new BrfManagerClient(http, store);

      await expect(client.callTool("get_connection_status")).rejects.toBeInstanceOf(BrfManagerAuthError);

      await store.save({ accessToken: "expired" });
      await expect(client.callTool("get_connection_status")).rejects.toBeInstanceOf(BrfManagerAuthError);
    });
  });

  it("throws BrfManagerApiError when MCP tool returns isError", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      await store.save({ accessToken: "tok" });
      const { fetch } = createMockFetch((call) => {
        const body = JSON.parse(call.body!) as { id: number; method: string };
        if (body.method === "initialize") return jsonResponse({ jsonrpc: "2.0", id: body.id, result: {} });
        return jsonResponse({
          jsonrpc: "2.0",
          id: body.id,
          result: { isError: true, content: [{ type: "text", text: "Cooperative not found" }] },
        });
      });

      const http = new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch });
      const client = new BrfManagerClient(http, store);
      await expect(client.callTool("get_cooperative_overview", { cooperativeId: "missing" })).rejects.toThrow(
        BrfManagerApiError,
      );
    });
  });

  it("strips terminal escape chars from error messages", () => {
    const evil = "bad \u001b[2J\u0007";
    expect(new BrfManagerApiError("tool", 0, evil).message).toBe("tool failed: bad [2J");
    expect(new BrfManagerApiError("tool", 500, JSON.stringify({ message: evil })).message).toBe("tool failed (HTTP 500): bad [2J");
    expect(new BrfManagerAuthError(evil).message).toBe("bad [2J");
    expect(new BrfManagerLoginError(evil).message).toBe("bad [2J");
  });

  it("refuses cross-origin requests in HttpClient", async () => {
    const { fetch } = createMockFetch(() => jsonResponse({}));
    const http = new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch });
    await expect(http.request("https://evil.example/steal", { bearerToken: "secret" })).rejects.toThrow(/Refusing to call/);
  });

  it("parses JSON and SSE bodies and strips terminal escape chars", () => {
    expect(parseMcpResponseBody('{"jsonrpc":"2.0","id":2,"result":{"ok":true}}', "application/json", 2).result).toEqual({
      ok: true,
    });
    expect(
      parseMcpResponseBody('event: message\ndata: {"jsonrpc":"2.0","id":3,"result":{"x":1}}\n\n', "text/event-stream", 3)
        .result,
    ).toEqual({ x: 1 });
    expect(stripControlChars({ a: "hi\u0007\nthere" })).toEqual({ a: "hi\nthere" });
    expect(stripControlChars({ "k\u009b2J": 1 })).toEqual({ k2J: 1 });
  });
});
