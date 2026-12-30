import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { spawn } from "node:child_process";
import type { FetchFn } from "../http.js";
import { BrfManagerLoginError } from "./errors.js";
import { jwtExpiresAt, parseJwtMetadata, type SessionStore, type StoredSession, userIdFromToken } from "./sessionStore.js";

export interface OAuthMetadata {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint?: string;
}

export interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
  error?: string;
  error_description?: string;
}

export interface PkcePair {
  verifier: string;
  challenge: string;
}

const DEFAULT_SCOPES = "openid profile email offline_access";

export function createPkcePair(): PkcePair {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function defaultOAuthMetadata(authServerUrl: string): OAuthMetadata {
  const base = authServerUrl.replace(/\/+$/, "");
  return {
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/clients/register`,
  };
}

/**
 * OAuth 2.1 + PKCE login against BRF Manager's Supabase authorization server
 * (advertised by https://www.brfmanager.se/.well-known/oauth-protected-resource).
 *
 * Uses Dynamic Client Registration (public client, token_endpoint_auth_method=none)
 * and a loopback 127.0.0.1 callback server so users can authenticate with BankID,
 * Google, or email magic link in their browser.
 */
export class LoginService {
  private readonly fetchFn: FetchFn;

  constructor(
    private readonly authServerUrl: string,
    private readonly store: SessionStore,
    fetchFn?: FetchFn,
  ) {
    this.fetchFn = fetchFn ?? fetch;
  }

  async discoverMetadata(): Promise<OAuthMetadata> {
    const url = `${this.authServerUrl.replace(/\/+$/, "")}/.well-known/oauth-authorization-server`;
    try {
      const res = await this.fetchFn(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) {
        const data = (await res.json()) as Partial<OAuthMetadata>;
        if (data.authorization_endpoint && data.token_endpoint) {
          return {
            issuer: data.issuer ?? this.authServerUrl,
            authorization_endpoint: data.authorization_endpoint,
            token_endpoint: data.token_endpoint,
            registration_endpoint: data.registration_endpoint,
          };
        }
      }
    } catch {
      // Fall back to the known Supabase OAuth paths.
    }
    return defaultOAuthMetadata(this.authServerUrl);
  }

  async registerClient(registrationEndpoint: string, redirectUri: string): Promise<string> {
    const res = await this.fetchFn(registrationEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_name: "brfmanager-cli",
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new BrfManagerLoginError(`OAuth client registration failed with HTTP ${res.status}: ${text.slice(0, 300)}`, res.status);
    }
    const body = JSON.parse(text) as { client_id?: string };
    if (!body.client_id) throw new BrfManagerLoginError("OAuth client registration returned no client_id.");
    return body.client_id;
  }

  async exchangeCode(params: {
    tokenEndpoint: string;
    clientId: string;
    code: string;
    redirectUri: string;
    codeVerifier: string;
  }): Promise<TokenResponse> {
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: params.clientId,
      code: params.code,
      redirect_uri: params.redirectUri,
      code_verifier: params.codeVerifier,
    });
    const res = await this.fetchFn(params.tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: form.toString(),
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await res.json().catch(() => null)) as TokenResponse | null;
    if (!res.ok || !body?.access_token) {
      const detail = body?.error_description || body?.error || `HTTP ${res.status}`;
      throw new BrfManagerLoginError(`Token exchange failed: ${detail}`, res.status);
    }
    return body;
  }

  /** Refreshes an expired access token using the stored refresh_token. */
  async refresh(session: StoredSession): Promise<StoredSession | null> {
    if (!session.refreshToken || !session.clientId) return null;
    const meta = await this.discoverMetadata();
    const form = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: session.clientId,
      refresh_token: session.refreshToken,
    });
    const res = await this.fetchFn(meta.token_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: form.toString(),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as TokenResponse | null;
    if (!body?.access_token) return null;
    // The server may omit refresh_token when it doesn't rotate it; the old one then stays valid.
    const tokens = { ...body, refresh_token: body.refresh_token ?? session.refreshToken };
    return this.persistTokens(tokens, session.clientId, session.cooperativeId ?? null);
  }

  /** Saves a pre-obtained bearer token directly (e.g. `brfmanager-cli login --token ...`). */
  async loginWithToken(accessToken: string, cooperativeId?: string | null): Promise<StoredSession> {
    const trimmed = accessToken.trim();
    if (!trimmed) throw new BrfManagerLoginError("Token must not be empty.");
    return this.persistTokens({ access_token: trimmed }, null, cooperativeId);
  }

  /** Runs the interactive browser OAuth 2.1 + PKCE login flow. */
  async loginWithBrowser(opts: {
    openBrowser?: boolean;
    timeoutMs?: number;
    onAuthUrl?: (url: string) => void;
    cooperativeId?: string | null;
  } = {}): Promise<StoredSession> {
    const meta = await this.discoverMetadata();
    if (!meta.registration_endpoint) {
      throw new BrfManagerLoginError("OAuth server does not advertise a registration_endpoint.");
    }

    const pkce = createPkcePair();
    const state = randomBytes(16).toString("base64url");
    const callback = await startCallbackServer(state, opts.timeoutMs ?? 300_000);

    try {
      const clientId = await this.registerClient(meta.registration_endpoint, callback.redirectUri);
      const authUrl = new URL(meta.authorization_endpoint);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("client_id", clientId);
      authUrl.searchParams.set("redirect_uri", callback.redirectUri);
      authUrl.searchParams.set("scope", DEFAULT_SCOPES);
      authUrl.searchParams.set("state", state);
      authUrl.searchParams.set("code_challenge", pkce.challenge);
      authUrl.searchParams.set("code_challenge_method", "S256");

      const urlStr = authUrl.toString();
      opts.onAuthUrl?.(urlStr);
      if (opts.openBrowser !== false) openInBrowser(urlStr);

      const code = await callback.code;
      const tokens = await this.exchangeCode({
        tokenEndpoint: meta.token_endpoint,
        clientId,
        code,
        redirectUri: callback.redirectUri,
        codeVerifier: pkce.verifier,
      });
      return this.persistTokens(tokens, clientId, opts.cooperativeId);
    } finally {
      callback.close();
    }
  }

  private async persistTokens(
    tokens: TokenResponse,
    clientId: string | null,
    cooperativeId?: string | null,
  ): Promise<StoredSession> {
    const accessToken = tokens.access_token!;
    const jwt = parseJwtMetadata(accessToken);
    const userId = userIdFromToken(accessToken);
    const email = typeof jwt?.email === "string" ? jwt.email : null;
    const expiresAt =
      typeof tokens.expires_in === "number"
        ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
        : (jwtExpiresAt(jwt)?.toISOString() ?? null);

    const previous = await this.store.get();
    const keepCoop = previous?.userId && previous.userId === userId ? (previous.cooperativeId ?? null) : null;
    return this.store.save({
      accessToken,
      // Never carried over from `previous`: that session may belong to another account.
      refreshToken: tokens.refresh_token ?? null,
      expiresAt,
      clientId,
      userId,
      email,
      cooperativeId: cooperativeId !== undefined ? cooperativeId : keepCoop,
    });
  }
}

interface CallbackHandle {
  redirectUri: string;
  code: Promise<string>;
  close: () => void;
}

function startCallbackServer(expectedState: string, timeoutMs: number): Promise<CallbackHandle> {
  return new Promise((resolveReady, rejectReady) => {
    let settleCode!: (code: string) => void;
    let failCode!: (err: Error) => void;
    const code = new Promise<string>((res, rej) => {
      settleCode = res;
      failCode = rej;
    });

    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const url = URL.parse(req.url ?? "/", "http://127.0.0.1");
      if (url?.pathname !== "/callback") {
        res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
        return;
      }
      const err = url.searchParams.get("error");
      const errDesc = url.searchParams.get("error_description");
      const receivedState = url.searchParams.get("state");
      const receivedCode = url.searchParams.get("code");

      // Not from our login attempt (any local page or process can call this port): keep waiting.
      if (receivedState !== expectedState) {
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" }).end(
          "<h1>Invalid callback</h1><p>State mismatch. Please retry from your terminal.</p>",
        );
        return;
      }
      if (err) {
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" }).end(
          "<h1>Login failed</h1><p>You can close this tab and return to your terminal.</p>",
        );
        failCode(new BrfManagerLoginError(`OAuth login failed: ${errDesc || err}`));
        return;
      }
      if (!receivedCode) {
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" }).end(
          "<h1>Invalid callback</h1><p>Missing code. Please retry from your terminal.</p>",
        );
        failCode(new BrfManagerLoginError("OAuth callback is missing the authorization code."));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(
        "<h1>Logged in to BRF Manager</h1><p>You can close this tab and return to your terminal.</p>",
      );
      settleCode(receivedCode);
    });

    const timer = setTimeout(() => {
      failCode(new BrfManagerLoginError("Timed out waiting for browser login to finish."));
      server.close();
    }, timeoutMs);
    timer.unref();

    server.once("error", rejectReady);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        rejectReady(new BrfManagerLoginError("Could not bind loopback callback server."));
        return;
      }
      resolveReady({
        redirectUri: `http://127.0.0.1:${addr.port}/callback`,
        code,
        close: () => {
          clearTimeout(timer);
          server.close();
        },
      });
    });
  });
}

/** The command that opens `url`. Windows avoids `cmd /c start`, where `&` in the URL ends the command. */
export function browserCommand(platform: NodeJS.Platform, url: string): [string, string[]] {
  if (platform === "win32") return ["rundll32", ["url.dll,FileProtocolHandler", url]];
  return [platform === "darwin" ? "open" : "xdg-open", [url]];
}

function openInBrowser(url: string): void {
  const [cmd, args] = browserCommand(process.platform, url);
  const child = spawn(cmd, args, { detached: true, stdio: "ignore" });
  // Non-fatal (e.g. no xdg-open): the URL is always printed to the terminal.
  child.on("error", () => undefined);
  child.unref();
}
