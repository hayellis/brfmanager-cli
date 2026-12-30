import { Command } from "commander";
import { getBoardMeetingDetails, listBoardMeetings, listBoardMembers } from "../api/brfmanager.js";
import { type BoardMeeting, type BoardMeetingDetails, type BoardMember, extractObject } from "../api/models.js";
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
