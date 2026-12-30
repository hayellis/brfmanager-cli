import { writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BrfManagerApiError, BrfManagerClient } from "../src/api/client.js";
import { buildSignedUploadUrl, uploadBoardProtocol } from "../src/api/protocolUpload.js";
import { SessionStore } from "../src/auth/sessionStore.js";
import { parseAttendeesInput, parseIsoDate } from "../src/commands/board.js";
import { HttpClient } from "../src/http.js";
import { createMockFetch, jsonResponse, withTempDir } from "./helpers.js";

const COOP_ID = "bb5346e5-e99b-4bcd-ae68-86f69f714a6b";
const AUTH_URL = "https://graddirfblcqhmcvmrhv.supabase.co/auth/v1";
const STORAGE_PATH = `board-protocols/${COOP_ID}/uploads/u1/12345-test.pdf`;

describe("buildSignedUploadUrl", () => {
  it("builds an HTTPS Supabase Storage signed upload URL", () => {
    const url = buildSignedUploadUrl(AUTH_URL, "offer-documents", STORAGE_PATH, "signed-tok-123");
    expect(url.toString()).toBe(
      `https://graddirfblcqhmcvmrhv.supabase.co/storage/v1/object/upload/sign/offer-documents/${STORAGE_PATH}?token=signed-tok-123`,
    );
  });

  it("rejects non-HTTPS storage URLs and incomplete metadata", () => {
    expect(() => buildSignedUploadUrl("http://supabase.local/auth/v1", "offer-documents", STORAGE_PATH, "tok")).toThrow(
      /non-HTTPS/,
    );
    expect(() => buildSignedUploadUrl(AUTH_URL, "", STORAGE_PATH, "tok")).toThrow(/incomplete/);
    expect(() => buildSignedUploadUrl(AUTH_URL, "offer-documents", STORAGE_PATH, "")).toThrow(/incomplete/);
  });
});

describe("uploadBoardProtocol", () => {
  it("runs all 3 steps without sending the BRF Manager bearer token to Supabase Storage", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      await store.save({ accessToken: "brf-secret-token" });

      const pdfBytes = Buffer.from("%PDF-1.4 test content");
      const { fetch, calls } = createMockFetch((call) => {
        if (call.url.endsWith("/api/trpc/boardWorkspace.createProtocolUploadUrl")) {
          return jsonResponse({
            result: {
              data: {
                json: {
                  path: STORAGE_PATH,
                  storagePath: STORAGE_PATH,
                  token: "upload-sign-token",
                  bucket: "offer-documents",
                },
              },
            },
          });
        }
        if (call.url.includes("/storage/v1/object/upload/sign/")) {
          return new Response(JSON.stringify({ Key: `offer-documents/${STORAGE_PATH}` }), { status: 200 });
        }
        if (call.url.endsWith("/api/trpc/boardWorkspace.createUploadedProtocolMeeting")) {
          return jsonResponse({
            result: {
              data: {
                json: {
                  id: "meeting-67",
                  cooperativeId: COOP_ID,
                  title: "Styrelsemöte 67",
                  meetingDate: "2026-10-20",
                  status: "final",
                  content: { workflowPhase: "signing", attendees: [] },
                  linkedEntities: [{ type: "user_file", id: "file-1", subtitle: "Signerat protokoll" }],
                },
              },
            },
          });
        }
        return jsonResponse({ error: "unexpected" }, 500);
      });

      const http = new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch });
      const client = new BrfManagerClient(http, store);

      const meeting = await uploadBoardProtocol(client, http, {
        cooperativeId: COOP_ID,
        title: "Styrelsemöte 67",
        meetingDate: "2026-10-20",
        fileName: "protokoll-67.pdf",
        fileBytes: pdfBytes,
        authServerUrl: AUTH_URL,
      });

      expect(meeting.id).toBe("meeting-67");
      expect(meeting.status).toBe("final");
      expect(calls).toHaveLength(3);

      // Step 1: createProtocolUploadUrl receives Bearer token
      expect(calls[0]!.url).toBe("https://www.brfmanager.se/api/trpc/boardWorkspace.createProtocolUploadUrl");
      expect(calls[0]!.headers.get("authorization")).toBe("Bearer brf-secret-token");
      expect(JSON.parse(calls[0]!.body!)).toEqual({
        json: { cooperativeId: COOP_ID, fileName: "protokoll-67.pdf", fileSize: pdfBytes.byteLength },
      });

      // Step 2: Supabase Storage signed upload MUST NOT receive Bearer token
      expect(calls[1]!.method).toBe("PUT");
      expect(calls[1]!.url).toBe(
        `https://graddirfblcqhmcvmrhv.supabase.co/storage/v1/object/upload/sign/offer-documents/${STORAGE_PATH}?token=upload-sign-token`,
      );
      expect(calls[1]!.headers.get("authorization")).toBeNull();
      expect(calls[1]!.headers.get("content-type")).toBe("application/pdf");

      // Step 3: createUploadedProtocolMeeting receives Bearer token and exact payload
      expect(calls[2]!.url).toBe("https://www.brfmanager.se/api/trpc/boardWorkspace.createUploadedProtocolMeeting");
      expect(calls[2]!.headers.get("authorization")).toBe("Bearer brf-secret-token");
      expect(JSON.parse(calls[2]!.body!)).toEqual({
        json: {
          cooperativeId: COOP_ID,
          title: "Styrelsemöte 67",
          meetingDate: "2026-10-20",
          fileName: "protokoll-67.pdf",
          storagePath: STORAGE_PATH,
          protocolType: "board_meeting",
          alreadySigned: true,
        },
      });
    });
  });

  it("updates attendees in step 4 when provided", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      await store.save({ accessToken: "brf-secret-token" });

      const attendees = [{ id: "m1", name: "Alice", role: "Ordförande" }];
      const { fetch, calls } = createMockFetch((call) => {
        if (call.url.endsWith("/api/trpc/boardWorkspace.createProtocolUploadUrl")) {
          return jsonResponse({
            result: { data: { json: { path: STORAGE_PATH, storagePath: STORAGE_PATH, token: "t", bucket: "offer-documents" } } },
          });
        }
        if (call.url.includes("/storage/v1/object/upload/sign/")) {
          return new Response("{}", { status: 200 });
        }
        if (call.url.endsWith("/api/trpc/boardWorkspace.createUploadedProtocolMeeting")) {
          return jsonResponse({
            result: {
              data: {
                json: {
                  id: "meeting-67",
                  cooperativeId: COOP_ID,
                  title: "Styrelsemöte 67",
                  meetingDate: "2026-10-20",
                  status: "final",
                  content: { workflowPhase: "signing", attendees: [] },
                },
              },
            },
          });
        }
        if (call.url.endsWith("/api/trpc/boardWorkspace.updateMeeting")) {
          return jsonResponse({
            result: {
              data: {
                json: {
                  id: "meeting-67",
                  cooperativeId: COOP_ID,
                  title: "Styrelsemöte 67",
                  meetingDate: "2026-10-20",
                  status: "final",
                  content: { workflowPhase: "signing", attendees },
                },
              },
            },
          });
        }
        return jsonResponse({}, 500);
      });

      const http = new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch });
      const client = new BrfManagerClient(http, store);

      const updated = await uploadBoardProtocol(client, http, {
        cooperativeId: COOP_ID,
        title: "Styrelsemöte 67",
        meetingDate: "2026-10-20",
        fileName: "protokoll-67.pdf",
        fileBytes: Buffer.from("%PDF-1.4"),
        attendees,
        authServerUrl: AUTH_URL,
      });

      expect(calls).toHaveLength(4);
      expect(calls[3]!.url).toBe("https://www.brfmanager.se/api/trpc/boardWorkspace.updateMeeting");
      expect(JSON.parse(calls[3]!.body!)).toEqual({
        json: {
          cooperativeId: COOP_ID,
          id: "meeting-67",
          title: "Styrelsemöte 67",
          meetingDate: "2026-10-20",
          status: "final",
          content: { workflowPhase: "signing", attendees },
        },
      });
      expect((updated.content as { attendees: unknown[] }).attendees).toEqual(attendees);
    });
  });

  it("throws BrfManagerApiError when storage upload fails and does not create the meeting", async () => {
    await withTempDir(async (dir) => {
      const store = new SessionStore(dir);
      await store.save({ accessToken: "brf-secret-token" });

      const { fetch, calls } = createMockFetch((call) => {
        if (call.url.endsWith("/api/trpc/boardWorkspace.createProtocolUploadUrl")) {
          return jsonResponse({
            result: { data: { json: { path: STORAGE_PATH, storagePath: STORAGE_PATH, token: "t", bucket: "offer-documents" } } },
          });
        }
        return new Response(JSON.stringify({ message: "Signature expired" }), { status: 403 });
      });

      const http = new HttpClient({ baseUrl: "https://www.brfmanager.se", fetch });
      const client = new BrfManagerClient(http, store);

      await expect(
        uploadBoardProtocol(client, http, {
          cooperativeId: COOP_ID,
          title: "Styrelsemöte 67",
          meetingDate: "2026-10-20",
          fileName: "protokoll-67.pdf",
          fileBytes: Buffer.from("%PDF-1.4"),
          authServerUrl: AUTH_URL,
        }),
      ).rejects.toThrow(BrfManagerApiError);
      expect(calls).toHaveLength(2);
    });
  });
});

describe("upload-protocol CLI parsers", () => {
  it("validates ISO dates", () => {
    expect(parseIsoDate("2026-10-20")).toBe("2026-10-20");
    expect(() => parseIsoDate("20-10-2026")).toThrow(/YYYY-MM-DD/);
  });

  it("parses attendees from inline JSON or a JSON file", async () => {
    expect(await parseAttendeesInput('[{"name":"Alice","role":"Ordförande"}]')).toEqual([
      { name: "Alice", role: "Ordförande" },
    ]);

    await withTempDir(async (dir) => {
      const file = path.join(dir, "attendees.json");
      await writeFile(file, JSON.stringify([{ name: "Bob", email: "bob@example.com" }]));
      expect(await parseAttendeesInput(file)).toEqual([{ name: "Bob", email: "bob@example.com" }]);
    });

    await expect(parseAttendeesInput("{}")).rejects.toThrow(/JSON array/);
  });
});
