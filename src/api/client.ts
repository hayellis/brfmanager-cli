import type { HttpClient } from "../http.js";
import { BrfManagerAuthError } from "../auth/errors.js";
import type { LoginService } from "../auth/loginService.js";
import { isExpiringSoon, type SessionStore, type StoredSession } from "../auth/sessionStore.js";
import { stripControlChars } from "../sanitize.js";
import { VERSION } from "../version.js";

export class BrfManagerApiError extends Error {
  constructor(
    readonly toolOrMethod: string,
    readonly status: number,
    readonly body: string,
  ) {
    const detail = errorDetail(body);
    super(stripControlChars(`${toolOrMethod} failed${status ? ` (HTTP ${status})` : ""}${detail ? `: ${detail}` : ""}`));
    this.name = "BrfManagerApiError";
  }
}

export function errorDetail(body: string): string {
  try {
    const parsed = JSON.parse(body) as {
      error_description?: unknown;
      error?: unknown;
      message?: unknown;
    };
    if (typeof parsed.error_description === "string" && parsed.error_description) {
      return parsed.error_description.slice(0, 300);
    }
    if (typeof parsed.message === "string" && parsed.message) return parsed.message.slice(0, 300);
    if (typeof parsed.error === "string" && parsed.error) return parsed.error.slice(0, 300);
    if (parsed.error && typeof parsed.error === "object" && "message" in parsed.error) {
      const msg = (parsed.error as { message?: unknown }).message;
      if (typeof msg === "string" && msg) return msg.slice(0, 300);
    }
  } catch {
    // not JSON
  }
  return body.trim().slice(0, 300);
}

export interface JsonRpcResponse<T = unknown> {
  jsonrpc?: string;
  id?: number | string | null;
  result?: T;
  error?: { code?: number; message?: string; data?: unknown };
}

export interface McpToolContent {
  type: string;
  text?: string;
}

export interface McpToolResult {
  content?: McpToolContent[];
  structuredContent?: unknown;
  isError?: boolean;
}

export interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

/**
 * Authenticated Streamable HTTP MCP client for https://www.brfmanager.se/api/mcp.
 *
 * Handles JSON-RPC 2.0 requests, both `application/json` and `text/event-stream` (SSE)
 * responses, optional `Mcp-Session-Id` negotiation, and automatic OAuth token refresh.
 */
export class BrfManagerClient {
  private nextId = 1;
  private mcpSessionId: string | null = null;
  private initialized = false;

  constructor(
    private readonly http: HttpClient,
    private readonly store: SessionStore,
    private readonly login?: LoginService,
  ) {}

  private async activeSession(): Promise<StoredSession> {
    let session = await this.store.get();
    if (!session) throw new BrfManagerAuthError("Not logged in. Run 'brfmanager-cli login'.");
    if (isExpiringSoon(session) && session.refreshToken && this.login) {
      const refreshed = await this.login.refresh(session);
      if (refreshed) session = refreshed;
    }
    return session;
  }

  /** Sends one raw JSON-RPC 2.0 request to `/api/mcp` with bearer auth and 401 refresh retry. */
  async rpc<T = unknown>(method: string, params?: Record<string, unknown>, timeoutMs = 60_000): Promise<T> {
    let session = await this.activeSession();
    const id = this.nextId++;
    const payload: Record<string, unknown> = { jsonrpc: "2.0", id, method };
    if (params !== undefined) payload.params = params;

    const send = async (token: string) => {
      const headers: Record<string, string> = {
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
      };
      if (this.mcpSessionId) headers["Mcp-Session-Id"] = this.mcpSessionId;
      return this.http.request("/api/mcp", {
        method: "POST",
        headers,
        body: payload,
        bearerToken: token,
        timeoutMs,
      });
    };

    let response = await send(session.accessToken);
    if (response.status === 401 && session.refreshToken && this.login) {
      await response.body?.cancel();
      const refreshed = await this.login.refresh(session);
      if (refreshed) {
        session = refreshed;
        response = await send(session.accessToken);
      }
    }

    if (response.status === 401) {
      await response.body?.cancel();
      throw new BrfManagerAuthError("Your BRF Manager login has expired or was revoked. Run 'brfmanager-cli login'.", 401);
    }

    const sid = response.headers.get("mcp-session-id");
    if (sid) this.mcpSessionId = sid;

    const text = await response.text();
    if (!response.ok) {
      throw new BrfManagerApiError(method, response.status, text);
    }

    const message = parseMcpResponseBody<T>(text, response.headers.get("content-type"), id);
    if (message.error) {
      throw new BrfManagerApiError(method, 0, message.error.message ?? JSON.stringify(message.error));
    }
    return message.result as T;
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    await this.rpc("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "brfmanager-cli", version: VERSION },
    });
    this.initialized = true;
  }

  /** Lists all tools advertised by the BRF Manager MCP server. */
  async listTools(): Promise<McpToolDefinition[]> {
    await this.ensureInitialized();
    const res = await this.rpc<{ tools?: McpToolDefinition[] }>("tools/list", {});
    return stripControlChars(res?.tools ?? []);
  }

  /** Calls a BRF Manager MCP tool and unwraps its JSON/text payload. */
  async callTool<T = unknown>(name: string, args: Record<string, unknown> = {}, timeoutMs = 60_000): Promise<T> {
    await this.ensureInitialized();
    const cleaned = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined));
    const res = await this.rpc<McpToolResult>("tools/call", { name, arguments: cleaned }, timeoutMs);
    if (res?.isError) {
      const msg = extractToolText(res) || `Tool '${name}' returned an error.`;
      throw new BrfManagerApiError(name, 0, msg);
    }
    return stripControlChars(unwrapToolResult<T>(res));
  }

  /** Sends one authenticated tRPC GET query to `/api/trpc/<procedure>?input=...` with 401 refresh retry. */
  async trpcQuery<T = unknown>(
    procedure: string,
    input: Record<string, unknown>,
    timeoutMs = 60_000,
  ): Promise<T> {
    const encoded = encodeURIComponent(JSON.stringify(serializeSuperJson(input)));
    return this.trpcRequest<T>(procedure, (token) =>
      this.http.request(`/api/trpc/${procedure}?input=${encoded}`, {
        method: "GET",
        headers: { Accept: "application/json" },
        bearerToken: token,
        timeoutMs,
      }),
    );
  }

  /** Sends one authenticated tRPC POST mutation to `/api/trpc/<procedure>` with 401 refresh retry. */
  async trpcMutation<T = unknown>(
    procedure: string,
    input: Record<string, unknown>,
    timeoutMs = 60_000,
  ): Promise<T> {
    const payload = serializeSuperJson(input);
    return this.trpcRequest<T>(procedure, (token) =>
      this.http.request(`/api/trpc/${procedure}`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: payload,
        bearerToken: token,
        timeoutMs,
      }),
    );
  }

  private async trpcRequest<T>(procedure: string, send: (token: string) => Promise<Response>): Promise<T> {
    let session = await this.activeSession();
    let response = await send(session.accessToken);
    if (response.status === 401 && session.refreshToken && this.login) {
      await response.body?.cancel();
      const refreshed = await this.login.refresh(session);
      if (refreshed) {
        session = refreshed;
        response = await send(session.accessToken);
      }
    }

    if (response.status === 401) {
      await response.body?.cancel();
      throw new BrfManagerAuthError("Your BRF Manager login has expired or was revoked. Run 'brfmanager-cli login'.", 401);
    }

    const text = await response.text();
    if (!response.ok) {
      throw new BrfManagerApiError(procedure, response.status, text);
    }

    return stripControlChars(parseTrpcResponseBody<T>(text, procedure));
  }
}

export interface SuperJsonPayload {
  json: Record<string, unknown>;
  meta?: {
    values: Record<string, string[]>;
    v: number;
  };
}

/**
 * Serializes a tRPC input object into a SuperJSON envelope `{ json, meta? }`.
 * Top-level `undefined` values are encoded as `null` in `json` with `meta.values[key] = ["undefined"]`
 * so SuperJSON restores `undefined` on the server; objects without `undefined` stay plain `{ json }`.
 */
export function serializeSuperJson(input: Record<string, unknown>): SuperJsonPayload {
  const json: Record<string, unknown> = {};
  const values: Record<string, string[]> = {};
  let hasMeta = false;

  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) {
      json[key] = null;
      values[key] = ["undefined"];
      hasMeta = true;
    } else {
      json[key] = value;
    }
  }

  return hasMeta ? { json, meta: { values, v: 1 } } : { json };
}

interface TrpcEnvelope<T = unknown> {
  result?: { data?: { json?: T; meta?: unknown } | T };
  error?: { json?: { message?: string }; message?: string };
}

function unwrapTrpcEnvelope<T>(value: unknown): TrpcEnvelope<T> | null {
  if (!value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    return value.length > 0 ? unwrapTrpcEnvelope<T>(value[0]) : null;
  }
  const obj = value as Record<string, unknown>;
  if ("result" in obj || "error" in obj) return obj as TrpcEnvelope<T>;
  if ("0" in obj && obj["0"] && typeof obj["0"] === "object") {
    return unwrapTrpcEnvelope<T>(obj["0"]);
  }
  return null;
}

function extractTrpcErrorMessage(error: NonNullable<TrpcEnvelope["error"]>): string {
  return error.json?.message ?? error.message ?? JSON.stringify(error);
}

function extractSuperJsonValue<T>(value: unknown): { found: true; value: T } | { found: false } {
  if (!value || typeof value !== "object") return { found: false };
  if (Array.isArray(value)) {
    for (const item of value) {
      const inner = extractSuperJsonValue<T>(item);
      if (inner.found) return inner;
    }
    return { found: false };
  }
  const obj = value as Record<string, unknown>;
  if ("json" in obj) return { found: true, value: obj.json as T };
  for (const child of Object.values(obj)) {
    const inner = extractSuperJsonValue<T>(child);
    if (inner.found) return inner;
  }
  return { found: false };
}

/**
 * Parses a tRPC response body: standard single JSON (`{ result: { data: { json } } }`),
 * batched array/object (`[{ result: ... }]` / `{ "0": { result: ... } }`), or
 * newline-delimited JSONL batched streaming responses.
 */
export function parseTrpcResponseBody<T = unknown>(body: string, procedure: string): T {
  const trimmed = body.trim();
  if (!trimmed) {
    throw new BrfManagerApiError(procedure, 0, "Empty response from tRPC endpoint.");
  }

  const tryEnvelope = (parsed: unknown): { resolved: true; value: T } | { resolved: false } => {
    const env = unwrapTrpcEnvelope<T>(parsed);
    if (!env) return { resolved: false };
    if (env.error) {
      throw new BrfManagerApiError(procedure, 0, extractTrpcErrorMessage(env.error));
    }
    if (env.result && "data" in env.result) {
      const data = env.result.data;
      if (data && typeof data === "object" && !Array.isArray(data) && "json" in data) {
        return { resolved: true, value: (data as { json?: T }).json as T };
      }
      if (!Array.isArray(data)) {
        return { resolved: true, value: data as T };
      }
    }
    return { resolved: false };
  };

  try {
    const parsed: unknown = JSON.parse(trimmed);
    const single = tryEnvelope(parsed);
    if (single.resolved) return single.value;
    const fallback = extractSuperJsonValue<T>(parsed);
    if (fallback.found) return fallback.value;
  } catch (err) {
    if (err instanceof BrfManagerApiError) throw err;
    // Fall through to JSONL parsing below.
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  let streamValue: { found: true; value: T } | { found: false } = { found: false };
  for (const line of lines) {
    let parsedLine: unknown;
    try {
      parsedLine = JSON.parse(line);
    } catch {
      continue;
    }
    const env = tryEnvelope(parsedLine);
    if (env.resolved) return env.value;
    const extracted = extractSuperJsonValue<T>(parsedLine);
    if (extracted.found) streamValue = extracted;
  }

  if (streamValue.found) return streamValue.value;
  throw new BrfManagerApiError(procedure, 0, `Unexpected tRPC response: ${trimmed.slice(0, 200)}`);
}

/** Parses either a JSON-RPC JSON body or a Streamable HTTP SSE stream (`data: {...}`). */
export function parseMcpResponseBody<T>(
  body: string,
  contentType: string | null,
  expectedId?: number | string,
): JsonRpcResponse<T> {
  const trimmed = body.trim();
  if (!trimmed) return {};
  if (contentType?.toLowerCase().includes("text/event-stream") || trimmed.startsWith("event:") || trimmed.startsWith("data:")) {
    const messages: JsonRpcResponse<T>[] = [];
    for (const block of trimmed.split(/\r?\n\r?\n/)) {
      const dataLines = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart());
      if (dataLines.length === 0) continue;
      const raw = dataLines.join("\n").trim();
      if (!raw || raw === "[DONE]") continue;
      try {
        messages.push(JSON.parse(raw) as JsonRpcResponse<T>);
      } catch {
        // ignore non-JSON SSE comments/pings
      }
    }
    if (expectedId !== undefined) {
      const matched = messages.find((m) => m.id === expectedId);
      if (matched) return matched;
    }
    return messages.at(-1) ?? {};
  }
  return JSON.parse(trimmed) as JsonRpcResponse<T>;
}

function extractToolText(res: McpToolResult | null | undefined): string {
  if (!res?.content) return "";
  return res.content
    .filter((c) => c.type === "text" && typeof c.text === "string")
    .map((c) => c.text!)
    .join("\n");
}

/** Unwraps `structuredContent`, or parses JSON from `content[].text`, or returns the plain text. */
export function unwrapToolResult<T>(res: McpToolResult | null | undefined): T {
  if (res?.structuredContent !== undefined) return res.structuredContent as T;
  const text = extractToolText(res).trim();
  if (!text) return null as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}
