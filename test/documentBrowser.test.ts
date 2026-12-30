import { describe, expect, it } from "vitest";
import {
  BrfManagerApiError,
  BrfManagerClient,
  parseTrpcResponseBody,
  serializeSuperJson,
} from "../src/api/client.js";
import {
  type DocumentBrowserItem,
  type RawCooperativeFileData,
  buildUpdateCooperativeFilePayload,
  findCooperativeFile,
  hasDocumentMetadataUpdates,
  listAllCooperativeFiles,
  normalizeBrowserFile,
  updateCooperativeFile,
} from "../src/api/documentBrowser.js";
import { LoginService } from "../src/auth/loginService.js";
import { SessionStore } from "../src/auth/sessionStore.js";
import {
  documentsCommand,
  formatBrowserFileRow,
  parseDocumentYear,
  updateDocumentCommand,
} from "../src/commands/documents.js";
import { HttpClient } from "../src/http.js";
import { createMockFetch, jsonResponse, makeJwt, withTempDir } from "./helpers.js";

const COOP_ID = "bb5346e5-e99b-4bcd-ae68-86f69f714a6b";
const FOLDER_ID = "71aa79de-bb7c-4bab-80e4-a1f5413a6f80";

function makeRawFile(overrides: Partial<RawCooperativeFileData> = {}): RawCooperativeFileData {
  return {
    id: "c641a9af-2a56-42b9-a4e4-b8d7754aaec8",
    cooperative_id: COOP_ID,
    file_name: "4 Bilaga 3 BR och RR Q1 2023.pdf",
    original_name: "4 Bilaga 3 BR och RR Q1 2023.pdf",
    description: "Typ: Protokoll",
    document_category: "protokoll",
    supplier_id: null,
    related_year: 2023,
    valid_until: null,
    responsible_person: null,
    folder_id: FOLDER_ID,
    portal_visibility: "board_internal",
    portal_target_type: "all",
    portal_target_id: null,
    member_access_level: "view",
    tenant_access_level: "view",
    evidence_content_hash: "abc123def456",
    file_size: 42000,
    file_type: "application/pdf",
    created_at: "2026-12-30T16:18:32.232312+00:00",
    updated_at: "2026-12-30T16:20:15.505382+00:00",
    ...overrides,
  };
}

function makeBrowserFileItem(
  overrides: Partial<RawCooperativeFileData> = {},
  folderPath: string | null = "Protokoll",
): DocumentBrowserItem {
  const raw = makeRawFile(overrides);
  return {
    type: "file",
    id: raw.id,
    name: raw.file_name,
    folderId: raw.folder_id,
    folderPath,
    fileId: raw.id,
    fileKind: "pdf",
    fileSize: raw.file_size,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
    archivedAt: null,
    fileData: raw,
  };
}

describe("serializeSuperJson", () => {
  it("omits meta when no values are undefined", () => {
    expect(serializeSuperJson({ cooperativeId: COOP_ID, page: 1, category: null })).toEqual({
      json: { cooperativeId: COOP_ID, page: 1, category: null },
    });
  });

  it("encodes undefined values with SuperJSON meta.values", () => {
    expect(
      serializeSuperJson({
        fileId: "f1",
        description: "Typ: Protokoll",
        portalTargetId: undefined,
        memberAccessLevel: "view",
        tenantAccessLevel: undefined,
      }),
    ).toEqual({
      json: {
        fileId: "f1",
        description: "Typ: Protokoll",
        portalTargetId: null,
        memberAccessLevel: "view",
        tenantAccessLevel: null,
      },
      meta: {
        values: {
          portalTargetId: ["undefined"],
          tenantAccessLevel: ["undefined"],
        },
        v: 1,
      },
    });
  });
});

describe("parseTrpcResponseBody", () => {
  it("parses standard non-batched SuperJSON responses including null/undefined", () => {
    expect(
      parseTrpcResponseBody(
        JSON.stringify({ result: { data: { json: { items: [], totalCount: 0 } } } }),
        "options.listDocumentBrowserItems",
      ),
    ).toEqual({ items: [], totalCount: 0 });

    expect(
      parseTrpcResponseBody(
        '{"result":{"data":{"json":null,"meta":{"values":["undefined"],"v":1}}}}',
        "options.updateCooperativeFile",
      ),
    ).toBeNull();
  });

  it("parses batched JSON array and keyed object responses", () => {
    expect(
      parseTrpcResponseBody(
        JSON.stringify([{ result: { data: { json: { ok: 1 } } } }]),
        "options.listDocumentBrowserItems",
      ),
    ).toEqual({ ok: 1 });

    expect(
      parseTrpcResponseBody(
        JSON.stringify({ "0": { result: { data: { json: { ok: 2 } } } } }),
        "options.listDocumentBrowserItems",
      ),
    ).toEqual({ ok: 2 });
  });

  it("parses newline-delimited JSONL batched streaming responses", () => {
    const jsonl = [
      '{"0":{"result":{"data":[0]}}}',
      '{"0":[[{"json":{"items":[{"type":"file","id":"f1"}],"totalCount":1}}]]}',
    ].join("\n");

    expect(parseTrpcResponseBody(jsonl, "options.listDocumentBrowserItems")).toEqual({
      items: [{ type: "file", id: "f1" }],
      totalCount: 1,
    });
  });

  it("throws BrfManagerApiError on tRPC errors and empty/malformed responses", () => {
    expect(() =>
      parseTrpcResponseBody(
        JSON.stringify({ error: { json: { message: "Forbidden" } } }),
        "options.updateCooperativeFile",
      ),
    ).toThrow(BrfManagerApiError);

    expect(() => parseTrpcResponseBody("", "options.listDocumentBrowserItems")).toThrow(BrfManagerApiError);
    expect(() => parseTrpcResponseBody("not-json", "options.listDocumentBrowserItems")).toThrow(BrfManagerApiError);
  });
});

describe("BrfManagerClient.trpcQuery", () => {
  it("sends GET with URI-encoded SuperJSON input, retries on 401 refresh, and strips control chars", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      const oldToken = makeJwt({ sub: "u-1", jti: "old" });
      const newToken = makeJwt({ sub: "u-1", jti: "new" });
      await store.save({ accessToken: oldToken, refreshToken: "rt-1", clientId: "cid-1" });

      const { fetch, calls } = createMockFetch((call) => {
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
        if (call.headers.get("authorization") === `Bearer ${oldToken}`) {
          return jsonResponse({ error: "unauthorized" }, 401);
        }
        return jsonResponse({
          result: { data: { json: { items: [{ name: "Bad\u001b[31mName" }], totalCount: 1 } } },
        });
      });

      const http = new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch });
      const login = new LoginService("https://auth.example.test", store, fetch);
      const client = new BrfManagerClient(http, store, login);

      const res = await client.trpcQuery<{ items: { name: string }[]; totalCount: number }>(
        "options.listDocumentBrowserItems",
        { cooperativeId: COOP_ID, page: 1 },
      );

      expect(res).toEqual({ items: [{ name: "Bad[31mName" }], totalCount: 1 });
      const trpcCall = calls.at(-1)!;
      expect(trpcCall.method).toBe("GET");
      expect(trpcCall.headers.get("authorization")).toBe(`Bearer ${newToken}`);
      const url = new URL(trpcCall.url);
      expect(url.pathname).toBe("/api/trpc/options.listDocumentBrowserItems");
      expect(JSON.parse(url.searchParams.get("input")!)).toEqual({
        json: { cooperativeId: COOP_ID, page: 1 },
      });
    });
  });
});

describe("buildUpdateCooperativeFilePayload", () => {
  it("preserves every existing metadata field when only fileName is overridden", () => {
    const raw = makeRawFile({
      description: "Typ: Protokoll",
      document_category: "protokoll",
      supplier_id: "sup-1",
      related_year: 2023,
      valid_until: "2027-12-31",
      responsible_person: "Styrelsen",
      folder_id: FOLDER_ID,
      portal_visibility: "board_internal",
      portal_target_type: "all",
      portal_target_id: null,
      member_access_level: "view",
      tenant_access_level: "view",
    });

    const payload = buildUpdateCooperativeFilePayload(raw, COOP_ID, {
      fileName: "Protokoll 2023-05-10.pdf",
    });

    expect(payload).toEqual({
      fileId: raw.id,
      cooperativeId: COOP_ID,
      fileName: "Protokoll 2023-05-10.pdf",
      description: "Typ: Protokoll",
      documentCategory: "protokoll",
      supplierId: "sup-1",
      relatedYear: 2023,
      validUntil: "2027-12-31",
      responsiblePerson: "Styrelsen",
      folderId: FOLDER_ID,
      portalVisibility: "board_internal",
      portalTargetType: "all",
      portalTargetId: undefined,
      memberAccessLevel: "view",
      tenantAccessLevel: "view",
    });
  });

  it("maps null portal_target_id, member_access_level, and tenant_access_level to undefined and preserves non-null values", () => {
    const allNull = buildUpdateCooperativeFilePayload(
      makeRawFile({
        portal_target_id: null,
        member_access_level: null,
        tenant_access_level: null,
      }),
      COOP_ID,
      { relatedYear: 2024 },
    );
    expect(allNull.portalTargetId).toBeUndefined();
    expect(allNull.memberAccessLevel).toBeUndefined();
    expect(allNull.tenantAccessLevel).toBeUndefined();

    const populated = buildUpdateCooperativeFilePayload(
      makeRawFile({
        portal_target_id: "target-1",
        member_access_level: "download",
        tenant_access_level: "none",
      }),
      COOP_ID,
      { relatedYear: 2024 },
    );
    expect(populated.portalTargetId).toBe("target-1");
    expect(populated.memberAccessLevel).toBe("download");
    expect(populated.tenantAccessLevel).toBe("none");
  });

  it("applies every explicit override including empty description string", () => {
    const payload = buildUpdateCooperativeFilePayload(makeRawFile(), COOP_ID, {
      fileName: "Renamed.pdf",
      relatedYear: 2025,
      description: "",
      documentCategory: "arsredovisning",
      folderId: "new-folder-id",
      portalVisibility: "members",
    });

    expect(payload.fileName).toBe("Renamed.pdf");
    expect(payload.relatedYear).toBe(2025);
    expect(payload.description).toBe("");
    expect(payload.documentCategory).toBe("arsredovisning");
    expect(payload.folderId).toBe("new-folder-id");
    expect(payload.portalVisibility).toBe("members");
  });

  it("detects whether a patch contains updates", () => {
    expect(hasDocumentMetadataUpdates({})).toBe(false);
    expect(hasDocumentMetadataUpdates({ fileName: "a.pdf" })).toBe(true);
    expect(hasDocumentMetadataUpdates({ relatedYear: 2024 })).toBe(true);
    expect(hasDocumentMetadataUpdates({ description: "" })).toBe(true);
    expect(hasDocumentMetadataUpdates({ documentCategory: "protokoll" })).toBe(true);
    expect(hasDocumentMetadataUpdates({ folderId: FOLDER_ID })).toBe(true);
    expect(hasDocumentMetadataUpdates({ portalVisibility: "board_internal" })).toBe(true);
  });
});

describe("listAllCooperativeFiles & findCooperativeFile", () => {
  it("paginates beyond 50 items, skips folder items, and returns full metadata", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      await store.save({ accessToken: "tok" });

      const allItems: DocumentBrowserItem[] = [
        ...Array.from({ length: 65 }, (_, i) =>
          makeBrowserFileItem(
            {
              id: `file-${i + 1}`,
              file_name: `Doc ${i + 1}.pdf`,
              related_year: 2020 + (i % 6),
              description: `Desc ${i + 1}`,
              evidence_content_hash: `hash-${i + 1}`,
            },
            "Protokoll",
          ),
        ),
        {
          type: "folder",
          id: FOLDER_ID,
          name: "Protokoll",
          folderId: FOLDER_ID,
          folderPath: "Protokoll",
          fileId: null,
          fileData: null,
        },
      ];

      const { fetch, calls } = createMockFetch((call) => {
        const url = new URL(call.url);
        const input = JSON.parse(url.searchParams.get("input")!).json as {
          page: number;
          pageSize: number;
          view: string;
        };
        expect(input.view).toBe("search");
        const start = (input.page - 1) * input.pageSize;
        const slice = allItems.slice(start, start + input.pageSize);
        return jsonResponse({
          result: {
            data: {
              json: {
                items: slice,
                totalCount: allItems.length,
                totals: { activeFileCount: 65, archivedFileCount: 0, activeTotalSize: 123456 },
              },
            },
          },
        });
      });

      const client = new BrfManagerClient(new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch }), store);
      const res = await listAllCooperativeFiles(client, COOP_ID, { pageSize: 30 });

      expect(calls).toHaveLength(3); // 30 + 30 + 6
      expect(res.items).toHaveLength(65);
      expect(res.items[0]).toMatchObject({
        id: "file-1",
        fileId: "file-1",
        fileName: "Doc 1.pdf",
        folderId: FOLDER_ID,
        folderPath: "Protokoll",
        documentCategory: "protokoll",
        relatedYear: 2020,
        description: "Desc 1",
        evidenceContentHash: "hash-1",
      });
      expect((res.raw as { hasMore: boolean; totalCount: number }).hasMore).toBe(false);
      expect((res.raw as { totalCount: number }).totalCount).toBe(65);

      // Respects limit without fetching remaining pages
      calls.length = 0;
      const limited = await listAllCooperativeFiles(client, COOP_ID, { pageSize: 30, limit: 10 });
      expect(calls).toHaveLength(1);
      expect(limited.items).toHaveLength(10);
      expect((limited.raw as { hasMore: boolean }).hasMore).toBe(true);

      // Finds a file on page 2 and stops before page 3
      calls.length = 0;
      const found = await findCooperativeFile(client, COOP_ID, "file-45", { pageSize: 30 });
      expect(calls).toHaveLength(2);
      expect(found?.file.fileName).toBe("Doc 45.pdf");
    });
  });

  it("uses folder view when folderId filter is provided", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      await store.save({ accessToken: "tok" });

      const { fetch, calls } = createMockFetch(() =>
        jsonResponse({
          result: {
            data: {
              json: { items: [makeBrowserFileItem()], totalCount: 1 },
            },
          },
        }),
      );

      const client = new BrfManagerClient(new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch }), store);
      const res = await listAllCooperativeFiles(client, COOP_ID, { folderId: FOLDER_ID });

      expect(res.items).toHaveLength(1);
      const url = new URL(calls[0]!.url);
      const input = JSON.parse(url.searchParams.get("input")!).json;
      expect(input.view).toBe("folder");
      expect(input.parentFolderId).toBe(FOLDER_ID);
    });
  });
});

describe("updateCooperativeFile", () => {
  it("fetches current fileData first and POSTs merged SuperJSON payload preserving untouched fields", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      await store.save({ accessToken: "brf-token" });

      const existing = makeBrowserFileItem({
        id: "c641a9af-2a56-42b9-a4e4-b8d7754aaec8",
        file_name: "Old Name.pdf",
        description: "Typ: Protokoll",
        document_category: "protokoll",
        related_year: null,
        folder_id: FOLDER_ID,
        portal_visibility: "board_internal",
        portal_target_type: "all",
        portal_target_id: null,
        member_access_level: "view",
        tenant_access_level: "view",
      });

      const { fetch, calls } = createMockFetch((call) => {
        if (call.url.includes("/api/trpc/options.listDocumentBrowserItems")) {
          return jsonResponse({
            result: { data: { json: { items: [existing], totalCount: 1 } } },
          });
        }
        if (call.url.endsWith("/api/trpc/options.updateCooperativeFile")) {
          return jsonResponse({
            result: { data: { json: null, meta: { values: ["undefined"], v: 1 } } },
          });
        }
        return jsonResponse({ error: "unexpected" }, 500);
      });

      const client = new BrfManagerClient(new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch }), store);
      const result = await updateCooperativeFile(client, COOP_ID, "c641a9af-2a56-42b9-a4e4-b8d7754aaec8", {
        fileName: "4 Bilaga 3 BR och RR Q1 2023.pdf",
      });

      expect(calls).toHaveLength(2);
      expect(calls[0]!.method).toBe("GET");
      expect(calls[1]!.method).toBe("POST");
      expect(calls[1]!.url).toBe("https://www.brfmanager.se/api/trpc/options.updateCooperativeFile");
      expect(JSON.parse(calls[1]!.body!)).toEqual({
        json: {
          fileId: "c641a9af-2a56-42b9-a4e4-b8d7754aaec8",
          cooperativeId: COOP_ID,
          fileName: "4 Bilaga 3 BR och RR Q1 2023.pdf",
          description: "Typ: Protokoll",
          documentCategory: "protokoll",
          supplierId: null,
          relatedYear: null,
          validUntil: null,
          responsiblePerson: null,
          folderId: FOLDER_ID,
          portalVisibility: "board_internal",
          portalTargetType: "all",
          portalTargetId: null,
          memberAccessLevel: "view",
          tenantAccessLevel: "view",
        },
        meta: {
          values: {
            portalTargetId: ["undefined"],
          },
          v: 1,
        },
      });
      expect(result.folderPath).toBe("Protokoll");
      expect(result.payload.description).toBe("Typ: Protokoll");
    });
  });

  it("fails cleanly without network calls when no update flags are provided", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      await store.save({ accessToken: "tok" });
      const { fetch, calls } = createMockFetch(() => jsonResponse({}, 500));
      const client = new BrfManagerClient(new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch }), store);

      await expect(updateCooperativeFile(client, COOP_ID, "file-1", {})).rejects.toThrow(/at least one field/);
      await expect(updateCooperativeFile(client, COOP_ID, "file-1", { fileName: "   " })).rejects.toThrow(/empty/);
      expect(calls).toHaveLength(0);
    });
  });

  it("fails cleanly and does not mutate when fileId is not found", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      await store.save({ accessToken: "tok" });
      const { fetch, calls } = createMockFetch(() =>
        jsonResponse({ result: { data: { json: { items: [], totalCount: 0 } } } }),
      );
      const client = new BrfManagerClient(new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch }), store);

      await expect(
        updateCooperativeFile(client, COOP_ID, "missing-id", { fileName: "New.pdf" }),
      ).rejects.toThrow(/No document with ID 'missing-id' found/);
      expect(calls).toHaveLength(1);
    });
  });
});

describe("document CLI helpers", () => {
  it("validates 4-digit years and formats browser file rows", () => {
    expect(parseDocumentYear("2024")).toBe(2024);
    expect(() => parseDocumentYear("24")).toThrow(/4-digit year/);
    expect(() => parseDocumentYear("abc")).toThrow(/4-digit year/);

    const file = normalizeBrowserFile(makeBrowserFileItem(), COOP_ID)!;
    expect(formatBrowserFileRow(file)).toEqual([
      "c641a9af-2a56-42b9-a4e4-b8d7754aaec8",
      "4 Bilaga 3 BR och RR Q1 2023.pdf",
      "Protokoll",
      "protokoll",
      "2023",
      "2026-12-30",
    ]);
  });

  it("registers --all and --folder-id options on documents and rename-document alias on update-document", () => {
    const docsCmd = documentsCommand();
    expect(docsCmd.options.map((o) => o.long)).toEqual(
      expect.arrayContaining(["--query", "--category", "--limit", "--all", "--folder-id", "--cooperative", "--json"]),
    );

    const cmd = updateDocumentCommand();
    expect(cmd.name()).toBe("update-document");
    expect(cmd.aliases()).toContain("rename-document");
    const longFlags = cmd.options.map((o) => o.long);
    expect(longFlags).toEqual(
      expect.arrayContaining([
        "--name",
        "--year",
        "--description",
        "--category",
        "--folder-id",
        "--visibility",
        "--cooperative",
        "--json",
      ]),
    );
  });
});
