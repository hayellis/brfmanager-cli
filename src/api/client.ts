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

  /** Sends one authenticated tRPC POST mutation to `/api/trpc/<procedure>` with 401 refresh retry. */
  async trpcMutation<T = unknown>(
    procedure: string,
    input: Record<string, unknown>,
    timeoutMs = 60_000,
  ): Promise<T> {
    let session = await this.activeSession();
    const send = (token: string) =>
      this.http.request(`/api/trpc/${procedure}`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: { json: input },
        bearerToken: token,
        timeoutMs,
      });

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

    const parsed = JSON.parse(text) as {
      result?: { data?: { json?: T } };
      error?: { json?: { message?: string }; message?: string };
    };
    if (parsed.error) {
      const msg = parsed.error.json?.message ?? parsed.error.message ?? JSON.stringify(parsed.error);
      throw new BrfManagerApiError(procedure, 0, msg);
    }
    return stripControlChars(parsed.result?.data?.json as T);
  }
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
