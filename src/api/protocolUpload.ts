import { BrfManagerApiError, type BrfManagerClient } from "./client.js";
import type { HttpClient } from "../http.js";

export interface ProtocolUploadUrlResult {
  path: string;
  token: string;
  storagePath: string;
  bucket: string;
}

export interface MeetingAttendee {
  id?: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  role?: string | null;
}

export interface UploadedProtocolMeeting {
  id: string;
  cooperativeId: string;
  title: string;
  meetingDate: string;
  status?: string;
  content?: Record<string, unknown>;
  linkedEntities?: Array<{ type?: string; id?: string; label?: string; subtitle?: string }>;
  [key: string]: unknown;
}

export interface UploadBoardProtocolOptions {
  cooperativeId: string;
  title: string;
  meetingDate: string;
  fileName: string;
  fileBytes: Uint8Array;
  protocolType?: string;
  alreadySigned?: boolean;
  attendees?: MeetingAttendee[];
  authServerUrl: string;
  timeoutMs?: number;
}

/** Builds a Supabase Storage signed upload URL from the Supabase auth server origin, bucket, storagePath, and token. */
export function buildSignedUploadUrl(
  authServerUrl: string,
  bucket: string,
  storagePath: string,
  token: string,
): URL {
  const originUrl = new URL(authServerUrl);
  if (originUrl.protocol !== "https:") {
    throw new Error(`Refusing non-HTTPS storage URL: ${originUrl.protocol}`);
  }
  const encodedPath = storagePath
    .split("/")
    .filter((seg) => seg.length > 0)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  if (!bucket || !encodedPath || !token) {
    throw new Error("BRF Manager returned incomplete signed upload metadata.");
  }
  const url = new URL(`/storage/v1/object/upload/sign/${encodeURIComponent(bucket)}/${encodedPath}`, originUrl.origin);
  url.searchParams.set("token", token);
  return url;
}

/**
 * Uploads a pre-signed historical board meeting protocol via BRF Manager's 3-step (+ optional attendees) flow:
 * 1. POST /api/trpc/boardWorkspace.createProtocolUploadUrl
 * 2. PUT raw PDF bytes to Supabase Storage signed upload URL (WITHOUT the BRF Manager bearer token)
 * 3. POST /api/trpc/boardWorkspace.createUploadedProtocolMeeting
 * 4. Optional POST /api/trpc/boardWorkspace.updateMeeting to attach attendees
 */
export async function uploadBoardProtocol(
  client: BrfManagerClient,
  http: HttpClient,
  opts: UploadBoardProtocolOptions,
): Promise<UploadedProtocolMeeting> {
  const uploadMeta = await client.trpcMutation<ProtocolUploadUrlResult>(
    "boardWorkspace.createProtocolUploadUrl",
    {
      cooperativeId: opts.cooperativeId,
      fileName: opts.fileName,
      fileSize: opts.fileBytes.byteLength,
    },
    opts.timeoutMs,
  );

  const storagePath = uploadMeta?.storagePath || uploadMeta?.path;
  const uploadUrl = buildSignedUploadUrl(opts.authServerUrl, uploadMeta?.bucket ?? "", storagePath ?? "", uploadMeta?.token ?? "");

  // Pre-signed Supabase Storage URLs must NOT receive the BRF Manager bearer token.
  const uploadRes = await http.fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": "application/pdf",
    },
    body: Buffer.from(opts.fileBytes),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
  });
  if (!uploadRes.ok) {
    const body = await uploadRes.text().catch(() => "");
    throw new BrfManagerApiError("uploadProtocolFile", uploadRes.status, body);
  }
  await uploadRes.body?.cancel();

  let meeting = await client.trpcMutation<UploadedProtocolMeeting>(
    "boardWorkspace.createUploadedProtocolMeeting",
    {
      cooperativeId: opts.cooperativeId,
      title: opts.title,
      meetingDate: opts.meetingDate,
      fileName: opts.fileName,
      storagePath,
      protocolType: opts.protocolType ?? "board_meeting",
      alreadySigned: opts.alreadySigned ?? true,
    },
    opts.timeoutMs,
  );

  if (opts.attendees && opts.attendees.length > 0) {
    meeting = await client.trpcMutation<UploadedProtocolMeeting>(
      "boardWorkspace.updateMeeting",
      {
        cooperativeId: opts.cooperativeId,
        id: meeting.id,
        title: meeting.title,
        meetingDate: meeting.meetingDate,
        status: meeting.status ?? "final",
        content: {
          ...(meeting.content ?? {}),
          attendees: opts.attendees,
        },
      },
      opts.timeoutMs,
    );
  }

  return meeting;
}
