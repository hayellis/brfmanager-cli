import { Command } from "commander";
import { listMaintenanceActions, listMaintenancePlans } from "../api/brfmanager.js";
import type { MaintenanceAction, MaintenancePlan } from "../api/models.js";
import { createContext } from "../context.js";
import { renderTable } from "../output.js";
import {
  type DataFlags,
  cooperativeCommand,
  cooperativeContext,
  dash,
  formatSek,
  jsonCommand,
  oneLine,
  parseId,
  parsePositiveInt,
  printJson,
} from "./shared.js";

export function formatPlanRow(p: MaintenancePlan): string[] {
  const start = p.startYear ?? p.startDate?.slice(0, 4);
  const end = p.endYear ?? p.endDate?.slice(0, 4);
  const period = start && end ? `${start}–${end}` : dash(start);
  return [p.id, oneLine(p.name, 40), period, typeof p.isActive === "boolean" ? (p.isActive ? "yes" : "no") : "-"];
}

export function formatActionRow(a: MaintenanceAction): string[] {
  return [
    a.id,
    dash(a.plannedDate?.slice(0, 4)),
    oneLine(a.specificationDisplayName ?? a.actionType, 42),
    oneLine(a.componentName, 30),
    dash(a.status),
    formatSek(a.costActual ?? a.estimatedCost),
  ];
}

export function plansCommand(): Command {
  return cooperativeCommand("plans")
    .description("List maintenance plans (underhållsplaner) for the cooperative.")
    .action(async (flags: DataFlags) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const plans = await listMaintenancePlans(client, cooperativeId);
      if (flags.json) return printJson(plans);
      if (plans.length === 0) {
        console.log("No maintenance plans found.");
        return;
      }
      console.log(renderTable(["ID", "Name", "Period", "Active"], plans.map(formatPlanRow)));
    });
}

export function actionsCommand(): Command {
  return jsonCommand("actions")
    .description("List maintenance actions in a maintenance plan.")
    .argument("<planId>", "maintenance plan ID (from 'brfmanager-cli plans')", parseId)
    .option("--page <n>", "page number", parsePositiveInt)
    .option("--limit <n>", "maximum number of actions", parsePositiveInt)
    .action(async (planId: string, flags: { page?: number; limit?: number; json?: boolean }) => {
      const { client } = createContext();
      const actions = await listMaintenanceActions(client, planId, {
        page: flags.page,
        limit: flags.limit,
      });
      if (flags.json) return printJson(actions);
      if (actions.length === 0) {
        console.log("No maintenance actions found.");
        return;
      }
      console.log(renderTable(["ID", "Year", "Action", "Component", "Status", "Cost"], actions.map(formatActionRow)));
    });
}
