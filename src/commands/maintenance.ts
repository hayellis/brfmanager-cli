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
  const period = p.startYear && p.endYear ? `${p.startYear}–${p.endYear}` : dash(p.startYear);
  return [p.id, oneLine(p.name ?? p.title, 40), period, dash(p.status), dash(p.actionsCount)];
}

export function formatActionRow(a: MaintenanceAction): string[] {
  const year = a.plannedYear ?? (a.plannedDate ? a.plannedDate.slice(0, 4) : null);
  const cost = a.costActual ?? a.baseCost ?? a.estimatedCost;
  return [
    a.id,
    dash(year),
    oneLine(a.title ?? a.name, 42),
    dash(a.status),
    formatSek(cost),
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
      console.log(renderTable(["ID", "Name", "Period", "Status", "Actions"], plans.map(formatPlanRow)));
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
      console.log(renderTable(["ID", "Year", "Action", "Status", "Cost"], actions.map(formatActionRow)));
    });
}
