import { Command, InvalidArgumentError } from "commander";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getBoardMeetingDetails, listBoardMeetings, listBoardMembers } from "../api/brfmanager.js";
import { type BoardMeeting, type BoardMeetingDetails, type BoardMember, extractObject } from "../api/models.js";
import { type MeetingAttendee, uploadBoardProtocol } from "../api/protocolUpload.js";
import { renderTable } from "../output.js";
import {
  type DataFlags,
  cooperativeCommand,
  cooperativeContext,
  dash,
  formatDate,
  keyValues,
  oneLine,
  parseId,
  parsePositiveInt,
  printJson,
} from "./shared.js";

export function formatBoardMemberRow(m: BoardMember): string[] {
  return [oneLine(m.name, 36), dash(m.role), dash(m.email)];
}

export function formatBoardMeetingRow(m: BoardMeeting): string[] {
  return [m.id, formatDate(m.meetingDate), oneLine(m.title, 45), dash(m.status)];
}

export function boardCommand(): Command {
  return cooperativeCommand("board")
    .description("List board members of the cooperative.")
    .action(async (flags: DataFlags) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const members = await listBoardMembers(client, cooperativeId);
      if (flags.json) return printJson(members);
      if (members.length === 0) {
        console.log("No board members found.");
        return;
      }
      console.log(renderTable(["Name", "Role", "Email"], members.map(formatBoardMemberRow)));
    });
}

export function meetingsCommand(): Command {
  return cooperativeCommand("meetings")
    .description("List board meetings.")
    .option("--limit <n>", "maximum number of meetings", parsePositiveInt)
    .action(async (flags: DataFlags & { limit?: number }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const meetings = await listBoardMeetings(client, cooperativeId, { limit: flags.limit });
      if (flags.json) return printJson(meetings);
      if (meetings.length === 0) {
        console.log("No board meetings found.");
        return;
      }
      console.log(renderTable(["ID", "Date", "Title", "Status"], meetings.map(formatBoardMeetingRow)));
    });
}

export function meetingCommand(): Command {
  return cooperativeCommand("meeting")
    .description("Show details of one board meeting.")
    .argument("<id>", "meeting ID (from 'brfmanager-cli meetings')", parseId)
    .action(async (id: string, flags: DataFlags) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const detail = await getBoardMeetingDetails(client, cooperativeId, id);
      if (flags.json) return printJson(detail);
      const meeting = extractObject<BoardMeetingDetails>(detail, "meeting");
      console.log(
        keyValues([
          ["ID", meeting.id],
          ["Title", meeting.title],
          ["Date", formatDate(meeting.meetingDate)],
          ["Status", meeting.status],
          ["Published", formatDate(meeting.publishedAt)],
        ]),
      );
      if (meeting.actions?.length) {
        console.log(
          renderTable(
            ["Action", "Status", "Responsible", "Due"],
            meeting.actions.map((a) => [oneLine(a.title), dash(a.status), dash(a.responsibleName), formatDate(a.dueDate)]),
          ),
        );
      }
    });
}

export function parseIsoDate(value: string): string {
  const v = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    throw new InvalidArgumentError(`'${value}' must be a date in YYYY-MM-DD format.`);
  }
  return v;
}

export async function parseAttendeesInput(value: string): Promise<MeetingAttendee[]> {
  const trimmed = value.trim();
  const raw = trimmed.startsWith("[") || trimmed.startsWith("{") ? trimmed : await readFile(trimmed, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid attendees JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!Array.isArray(parsed) || !parsed.every((item) => item && typeof item === "object" && !Array.isArray(item))) {
    throw new Error("Attendees must be a JSON array of attendee objects.");
  }
  return parsed as MeetingAttendee[];
}

export function uploadProtocolCommand(): Command {
  return cooperativeCommand("upload-protocol")
    .description("Upload a pre-signed historical board meeting protocol PDF and create a finalized meeting.")
    .argument("<file>", "path to the protocol PDF file")
    .requiredOption("--title <title>", "meeting title (e.g. 'Styrelsemöte 67')")
    .requiredOption("--date <YYYY-MM-DD>", "meeting date in YYYY-MM-DD format", parseIsoDate)
    .option("--type <protocolType>", "protocol type", "board_meeting")
    .option("--already-signed", "mark the protocol as already signed", true)
    .option("--no-already-signed", "mark the protocol as not yet signed")
    .option("--attendees <json-or-file>", "optional JSON array (or path to JSON file) of meeting attendees")
    .action(
      async (
        file: string,
        flags: DataFlags & {
          title: string;
          date: string;
          type: string;
          alreadySigned: boolean;
          attendees?: string;
        },
      ) => {
        const fileBytes = await readFile(file);
        const fileName = path.basename(file);
        const attendees = flags.attendees ? await parseAttendeesInput(flags.attendees) : undefined;
        const { client, http, options, cooperativeId } = await cooperativeContext(flags);

        const meeting = await uploadBoardProtocol(client, http, {
          cooperativeId,
          title: flags.title,
          meetingDate: flags.date,
          fileName,
          fileBytes,
          protocolType: flags.type,
          alreadySigned: flags.alreadySigned,
          attendees,
          authServerUrl: options.authServerUrl,
        });

        if (flags.json) return printJson(meeting);
        const rows: [string, string | number | null | undefined][] = [
          ["ID", meeting.id],
          ["Title", meeting.title],
          ["Date", formatDate(meeting.meetingDate)],
          ["Status", meeting.status],
          ["File", fileName],
        ];
        if (attendees?.length) rows.push(["Attendees", attendees.length]);
        console.log(keyValues(rows));
      },
    );
}
