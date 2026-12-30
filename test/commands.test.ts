import { describe, expect, it } from "vitest";
import { BrfManagerClient } from "../src/api/client.js";
import { LoginService } from "../src/auth/loginService.js";
import { SessionStore } from "../src/auth/sessionStore.js";
import { assertDownloadUrl, formatDocumentRow } from "../src/commands/documents.js";
import { formatCooperativeRow } from "../src/commands/cooperatives.js";
import { formatActionRow, formatPlanRow } from "../src/commands/maintenance.js";
import { fillPlaceholders, parseFieldValue, parseKeyValue } from "../src/commands/mcp.js";
import { findCooperative } from "../src/commands/session.js";
import { resolveCooperativeId } from "../src/commands/shared.js";
import { HttpClient } from "../src/http.js";
import { redactSensitive } from "../src/redact.js";
import { createMockFetch, jsonResponse, mcpToolOk, withTempDir } from "./helpers.js";

describe("cooperative resolution", () => {
  it("prefers --cooperative, then env, then session, then sole cooperative", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      await store.save({ accessToken: "tok", cooperativeId: "from-session" });

      const { fetch } = createMockFetch((call) => {
        const body = JSON.parse(call.body!) as { id: number; method: string };
        if (body.method === "initialize") return jsonResponse({ jsonrpc: "2.0", id: body.id, result: {} });
        return jsonResponse(mcpToolOk(body.id, { cooperatives: [{ id: "only-coop", name: "Brf Solen" }] }));
      });

      const http = new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch });
      const login = new LoginService("https://auth.example.test", store, fetch);
      const client = new BrfManagerClient(http, store, login);

      const baseOpts = {
        baseUrl: "https://www.brfmanager.se",
        authServerUrl: "https://auth.example.test",
        configDir: dir,
        verbose: false,
      };

      expect(await resolveCooperativeId({ options: { ...baseOpts, envCooperativeId: "from-env" }, store, http, login, client }, "from-flag")).toBe("from-flag");
      expect(await resolveCooperativeId({ options: { ...baseOpts, envCooperativeId: "from-env" }, store, http, login, client })).toBe("from-env");
      expect(await resolveCooperativeId({ options: baseOpts, store, http, login, client })).toBe("from-session");

      await store.setCooperative(null);
      expect(await resolveCooperativeId({ options: baseOpts, store, http, login, client })).toBe("only-coop");
    });
  });
});

describe("findCooperative", () => {
  const lookup = (id: string, overview: (rpcId: number) => Response) =>
    withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      await store.save({ accessToken: "tok" });
      const { fetch } = createMockFetch((call) => {
        const body = JSON.parse(call.body!) as { id: number; method: string; params: { name?: string; arguments?: { limit?: number } } };
        if (body.method === "initialize") return jsonResponse({ jsonrpc: "2.0", id: body.id, result: {} });
        if (body.params.name === "get_cooperative_overview") return overview(body.id);
        // Like the real server, which rejects a larger limit.
        expect(body.params.arguments?.limit ?? 0).toBeLessThanOrEqual(50);
        return jsonResponse(mcpToolOk(body.id, { cooperatives: [{ id: "c1", name: "Brf Solen" }] }));
      });
      return findCooperative(new BrfManagerClient(new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch }), store), id);
    });
  const toolError = (id: number) =>
    jsonResponse({ jsonrpc: "2.0", id, result: { isError: true, content: [{ type: "text", text: "not found" }] } });

  it("accepts listed cooperatives and ones only the overview knows", async () => {
    expect((await lookup("c1", toolError)).name).toBe("Brf Solen");
    expect(await lookup("c200", (id) => jsonResponse(mcpToolOk(id, { name: "Brf Månen" })))).toEqual({ id: "c200", name: "Brf Månen" });
    expect((await lookup("c200", (id) => jsonResponse(mcpToolOk(id, { cooperative: { name: "Brf Månen" } })))).name).toBe("Brf Månen");
  });

  it("rejects unknown IDs with the server's message and rethrows HTTP failures", async () => {
    await expect(lookup("typo", toolError)).rejects.toThrow(/Could not find cooperative 'typo': .*not found/);
    await expect(lookup("typo", (id) => jsonResponse(mcpToolOk(id, null)))).rejects.toThrow(/No cooperative with ID 'typo'/);
    await expect(lookup("typo", () => jsonResponse({}, 503))).rejects.toThrow(/HTTP 503/);
  });
});

describe("mcp command helpers", () => {
  it("parses key=value and typed field values", () => {
    expect(parseKeyValue("a=b=c")).toEqual(["a", "b=c"]);
    expect(() => parseKeyValue("noequals")).toThrow();
    expect(parseFieldValue("42")).toBe(42);
    expect(parseFieldValue("true")).toBe(true);
    expect(parseFieldValue('["a","b"]')).toEqual(["a", "b"]);
    expect(parseFieldValue("hello")).toBe("hello");
  });

  it("replaces {cooperative} lazily", async () => {
    let called = 0;
    const getCoop = async () => {
      called++;
      return "coop-1";
    };
    expect(await fillPlaceholders("plain", getCoop)).toBe("plain");
    expect(called).toBe(0);
    expect(await fillPlaceholders('{"cooperativeId":"{cooperative}"}', getCoop)).toBe('{"cooperativeId":"coop-1"}');
    expect(called).toBe(1);
  });
});

describe("formatting, redaction, and download safety", () => {
  it("formats cooperative, document, plan, and action rows", () => {
    expect(formatCooperativeRow({ id: "c1", name: "Brf Eken", orgNumber: "769600-0001", city: "Stockholm", apartmentsCount: 24 })).toEqual([
      "c1",
      "Brf Eken",
      "769600-0001",
      "Stockholm",
      "24",
    ]);
    expect(formatDocumentRow({ id: "d1", fileName: "Stadgar.pdf", category: "stadgar", folderName: "Grund", updatedAt: "2026-01-15T10:00:00Z" })[1]).toBe("Stadgar.pdf");
    expect(formatPlanRow({ id: "p1", name: "Plan 2026", startYear: 2026, endYear: 2056, status: "active", actionsCount: 12 })[2]).toBe("2026–2056");
    expect(formatActionRow({ id: "a1", title: "Takomläggning", plannedYear: 2028, status: "planned", baseCost: 500000 })[1]).toBe("2028");
  });

  it("redacts sensitive keys recursively", () => {
    expect(redactSensitive({ accessToken: "secret", nested: { refresh_token: "rt", name: "ok" } })).toEqual({
      accessToken: "[redacted]",
      nested: { refresh_token: "[redacted]", name: "ok" },
    });
  });

  it("rejects non-HTTPS download URLs", () => {
    expect(() => assertDownloadUrl("http://example.com/file.pdf")).toThrow(/non-HTTPS/);
    expect(assertDownloadUrl("https://storage.supabase.co/file.pdf").protocol).toBe("https:");
  });
});
