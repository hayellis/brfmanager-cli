import { Command } from "commander";
import { getTaskDetails, listTasks } from "../api/brfmanager.js";
import type { TaskItem } from "../api/models.js";
import { createContext } from "../context.js";
import { renderTable } from "../output.js";
import {
  type DataFlags,
  cooperativeCommand,
  cooperativeContext,
  dash,
  formatDate,
  jsonCommand,
  keyValues,
  oneLine,
  parseId,
  parsePositiveInt,
  printJson,
} from "./shared.js";

export function formatTaskRow(t: TaskItem): string[] {
  return [
    t.id,
    oneLine(t.title ?? t.name, 42),
    dash(t.status),
    dash(t.priority),
    formatDate(t.dueDate),
    dash(t.assigneeName),
  ];
}

export function tasksCommand(): Command {
  return cooperativeCommand("tasks")
    .description("List tasks for the cooperative.")
    .option("--status <status>", "filter by task status")
    .option("--priority <priority>", "filter by priority")
    .option("-q, --search <text>", "search tasks by text")
    .option("--limit <n>", "maximum number of tasks", parsePositiveInt)
    .action(async (flags: DataFlags & { status?: string; priority?: string; search?: string; limit?: number }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const tasks = await listTasks(client, {
        cooperativeId,
        status: flags.status,
        priority: flags.priority,
        search: flags.search,
        limit: flags.limit,
      });
      if (flags.json) return printJson(tasks);
      if (tasks.length === 0) {
        console.log("No tasks found.");
        return;
      }
      console.log(renderTable(["ID", "Title", "Status", "Priority", "Due", "Assignee"], tasks.map(formatTaskRow)));
    });
}

export function taskCommand(): Command {
  return jsonCommand("task")
    .description("Show details of one task.")
    .argument("<id>", "task ID (from 'brfmanager-cli tasks')", parseId)
    .action(async (id: string, flags: { json?: boolean }) => {
      const { client } = createContext();
      const detail = await getTaskDetails(client, id);
      if (flags.json) return printJson(detail);
      console.log(
        keyValues([
          ["ID", String(detail.id ?? id)],
          ["Title", (detail.title ?? detail.name) as string | undefined],
          ["Status", detail.status as string | undefined],
          ["Priority", detail.priority as string | undefined],
          ["Due", formatDate(detail.dueDate as string | undefined)],
          ["Assignee", detail.assigneeName as string | undefined],
        ]),
      );
    });
}
