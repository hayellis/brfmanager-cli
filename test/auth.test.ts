import { stat } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { browserCommand, createPkcePair, LoginService } from "../src/auth/loginService.js";
import { isExpiringSoon, parseJwtMetadata, SessionStore, userIdFromToken } from "../src/auth/sessionStore.js";
import { createMockFetch, jsonResponse, makeJwt, withTempDir } from "./helpers.js";

describe("SessionStore", () => {
  it("saves with 0600 permissions, reads back, updates cooperative, and clears", async () => {
    await withTempDir(async (dir) => {
      const token = makeJwt({ sub: "user-123", email: "board@example.se", exp: 1900000000 });
      const store = new SessionStore(dir);
      expect(await store.get()).toBeNull();

      await store.save({
        accessToken: token,
        refreshToken: "rt-1",
        clientId: "cid-1",
        userId: "user-123",
        email: "board@example.se",
      });

      if (process.platform !== "win32") {
        const info = await stat(store.sessionFile);
        expect(info.mode & 0o777).toBe(0o600);
      }

      const loaded = await store.get();
      expect(loaded?.accessToken).toBe(token);
      expect(loaded?.refreshToken).toBe("rt-1");
      expect(loaded?.email).toBe("board@example.se");
      expect(loaded?.cooperativeId).toBeNull();

      await store.setCooperative("coop-42");
      expect((await store.get())?.cooperativeId).toBe("coop-42");

      expect(await store.clear()).toBe(true);
      expect(await store.clear()).toBe(false);
      expect(await store.get()).toBeNull();
    });
  });

  it("falls back to seed session when session.json is absent", async () => {
    await withTempDir(async (dir) => {
      const token = makeJwt({ sub: "u-seed" });
      const store = new SessionStore(dir, { accessToken: token, userId: "u-seed", cooperativeId: "c-1" });
      const s = await store.get();
      expect(s?.accessToken).toBe(token);
      expect(s?.cooperativeId).toBe("c-1");
    });
  });

  it("never writes the seed token to disk when choosing a cooperative", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir, { accessToken: "env-token" });
      await expect(store.setCooperative("c-1")).rejects.toThrow(/BRFMANAGER_COOPERATIVE_ID/);
      await expect(stat(store.sessionFile)).rejects.toThrow(/ENOENT/);

      await store.save({ accessToken: "saved-token" });
      // get() falls back to the seed if the file vanishes, so it must not be what gets saved.
      store.get = async () => ({ accessToken: "env-token" });
      await store.setCooperative("c-1");
      expect(await new SessionStore(dir).get()).toMatchObject({ accessToken: "saved-token", cooperativeId: "c-1" });
    });
  });

  it("extracts JWT metadata and detects expiring-soon sessions", () => {
    const token = makeJwt({ sub: "abc", email: "a@b.se", exp: 2000000000 });
    expect(userIdFromToken(token)).toBe("abc");
    expect(parseJwtMetadata("not-a-jwt")).toBeNull();

    const now = Date.parse("2026-12-16T12:00:00Z");
    expect(isExpiringSoon({ accessToken: "t", expiresAt: "2026-12-16T12:00:30Z" }, 60_000, now)).toBe(true);
    expect(isExpiringSoon({ accessToken: "t", expiresAt: "2026-12-16T12:05:00Z" }, 60_000, now)).toBe(false);
  });
});

describe("LoginService", () => {
  it("generates S256 PKCE verifier/challenge pairs", () => {
    const a = createPkcePair();
    const b = createPkcePair();
    expect(a.verifier.length).toBeGreaterThanOrEqual(40);
    expect(a.challenge.length).toBeGreaterThanOrEqual(40);
    expect(a.verifier).not.toBe(b.verifier);
  });

  it("discovers metadata, registers client, exchanges code, and refreshes tokens", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      const access1 = makeJwt({ sub: "u-1", email: "user@brf.se" });
      const access2 = makeJwt({ sub: "u-1", email: "user@brf.se" });

      const { fetch, calls } = createMockFetch((call) => {
        if (call.url.endsWith("/.well-known/oauth-authorization-server")) {
          return jsonResponse({
            issuer: "https://auth.example.test/auth/v1",
            authorization_endpoint: "https://auth.example.test/auth/v1/oauth/authorize",
            token_endpoint: "https://auth.example.test/auth/v1/oauth/token",
            registration_endpoint: "https://auth.example.test/auth/v1/oauth/clients/register",
          });
        }
        if (call.url.endsWith("/oauth/clients/register")) {
          return jsonResponse({ client_id: "registered-client-1" }, 201);
        }
        if (call.url.endsWith("/oauth/token")) {
          if (call.body?.includes("grant_type=refresh_token")) {
            return jsonResponse({ access_token: access2, refresh_token: "rt-2", expires_in: 3600 });
          }
          return jsonResponse({ access_token: access1, refresh_token: "rt-1", expires_in: 3600 });
        }
        return jsonResponse({ error: "unexpected" }, 500);
      });

      const login = new LoginService("https://auth.example.test/auth/v1", store, fetch);
      const meta = await login.discoverMetadata();
      expect(meta.registration_endpoint).toContain("/oauth/clients/register");

      const clientId = await login.registerClient(meta.registration_endpoint!, "http://127.0.0.1:9999/callback");
      expect(clientId).toBe("registered-client-1");

      const tokens = await login.exchangeCode({
        tokenEndpoint: meta.token_endpoint,
        clientId,
        code: "code-xyz",
        redirectUri: "http://127.0.0.1:9999/callback",
        codeVerifier: "verifier-xyz",
      });
      expect(tokens.access_token).toBe(access1);

      const saved = await store.save({
        accessToken: access1,
        refreshToken: "rt-1",
        clientId,
        userId: "u-1",
        cooperativeId: "coop-9",
      });
      const refreshed = await login.refresh(saved);
      expect(refreshed?.accessToken).toBe(access2);
      expect(refreshed?.refreshToken).toBe("rt-2");
      expect(refreshed?.cooperativeId).toBe("coop-9");
      expect(calls.length).toBeGreaterThanOrEqual(4);
    });
  });

  it("saves static tokens via loginWithToken", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      const login = new LoginService("https://auth.example.test/auth/v1", store);
      const token = makeJwt({ sub: "u-static", email: "static@brf.se" });
      const session = await login.loginWithToken(token, "coop-1");
      expect(session.userId).toBe("u-static");
      expect(session.email).toBe("static@brf.se");
      expect(session.cooperativeId).toBe("coop-1");
    });
  });

  it("doesn't carry another account's refresh token into a static-token login", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      await store.save({ accessToken: makeJwt({ sub: "alice" }), refreshToken: "alice-rt", clientId: "alice-cid", userId: "alice" });
      const session = await new LoginService("https://auth.example.test", store).loginWithToken(makeJwt({ sub: "bob" }));
      expect(session).toMatchObject({ userId: "bob", refreshToken: null, clientId: null });
    });
  });

  it("keeps the refresh token when a refresh response omits it", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      const { fetch } = createMockFetch(() => jsonResponse({ access_token: "new" }));
      const refreshed = await new LoginService("https://auth.example.test", store, fetch).refresh({
        accessToken: "old",
        refreshToken: "rt-1",
        clientId: "cid-1",
      });
      expect(refreshed).toMatchObject({ accessToken: "new", refreshToken: "rt-1", clientId: "cid-1" });
    });
  });
});

describe("browser login", () => {
  /** Runs loginWithBrowser; `visit` plays the browser, using real requests to the loopback callback. */
  const browserLogin = (visit: (callback: URL, state: string) => Promise<void>, openBrowser = false) =>
    withTempDir(async (dir) => {
      const { fetch: authFetch } = createMockFetch((call) => {
        if (call.url.endsWith("/register")) return jsonResponse({ client_id: "cid-1" });
        if (call.url.endsWith("/token")) return jsonResponse({ access_token: "access", refresh_token: "rt-1" });
        return jsonResponse({}, 404);
      });
      let visited: Promise<void> | undefined;
      const login = new LoginService("https://auth.example.test", new SessionStore(dir), authFetch).loginWithBrowser({
        openBrowser,
        timeoutMs: 3000,
        onAuthUrl: (raw) => {
          const url = new URL(raw);
          visited = visit(new URL(url.searchParams.get("redirect_uri")!), url.searchParams.get("state")!);
        },
      });
      const [result] = await Promise.allSettled([login]);
      await visited;
      if (result.status === "rejected") throw result.reason;
      return result.value;
    });
  const get = async (callback: URL, params: Record<string, string>) =>
    (await fetch(`${callback}?${new URLSearchParams(params)}`)).status;

  it("ignores malformed and wrong-state callbacks, then accepts the real one", async () => {
    const session = await browserLogin(async (callback, state) => {
      expect((await fetch(`${callback.origin}//`)).status).toBe(404);
      expect(await get(callback, { error: "denied" })).toBe(400);
      expect(await get(callback, { state: "wrong", code: "evil" })).toBe(400);
      expect(await get(callback, { state, code: "good" })).toBe(200);
    });
    expect(session).toMatchObject({ accessToken: "access", refreshToken: "rt-1", clientId: "cid-1" });
  });

  it("fails on an OAuth error with the right state", async () => {
    const login = browserLogin(async (callback, state) => {
      await get(callback, { state, error: "access_denied" });
    });
    await expect(login).rejects.toThrow("OAuth login failed: access_denied");
  });

  it("survives a missing browser opener", async () => {
    vi.stubEnv("PATH", "/nonexistent");
    try {
      const session = await browserLogin(async (callback, state) => {
        await new Promise((resolve) => setTimeout(resolve, 50)); // let spawn's error event fire
        await get(callback, { state, code: "good" });
      }, true);
      expect(session.accessToken).toBe("access");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("passes the whole URL to the opener without a shell", () => {
    const url = "https://auth.example.test/authorize?a=1&b=2";
    expect(browserCommand("win32", url)).toEqual(["rundll32", ["url.dll,FileProtocolHandler", url]]);
    expect(browserCommand("darwin", url)).toEqual(["open", [url]]);
    expect(browserCommand("linux", url)).toEqual(["xdg-open", [url]]);
  });
});
