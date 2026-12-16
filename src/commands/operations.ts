import { Command } from "commander";
import {
  getAgreementDetails,
  getIncident,
  getParkingOverview,
  getProjectDetails,
  listComplianceRequirements,
  listIncidents,
  listProjects,
  listWorkOrders,
  searchAgreements,
} from "../api/brfmanager.js";
import type {
  AgreementItem,
  ComplianceRequirement,
  IncidentItem,
  ProjectItem,
  WorkOrderItem,
} from "../api/models.js";
import { createContext } from "../context.js";
import { renderTable } from "../output.js";
import {
  type DataFlags,
  cooperativeCommand,
  cooperativeContext,
  dash,
  formatDate,
  formatSek,
  jsonCommand,
  keyValues,
  oneLine,
  parseId,
  parsePositiveInt,
  printJson,
} from "./shared.js";

export function formatIncidentRow(i: IncidentItem): string[] {
  return [
    i.id,
    oneLine(i.title ?? i.subject, 42),
    dash(i.status),
    dash(i.priority),
    formatDate(i.createdAt),
  ];
}

export function formatWorkOrderRow(w: WorkOrderItem): string[] {
  return [
    w.id,
    oneLine(w.title, 40),
    dash(w.status),
    oneLine(w.supplierName ?? w.contractorName, 28),
    formatDate(w.dueDate ?? w.createdAt),
  ];
}

export function formatAgreementRow(a: AgreementItem): string[] {
  return [
    a.id,
    oneLine(a.name ?? a.title, 36),
    oneLine(a.supplierName ?? a.vendor, 26),
    dash(a.status),
    formatDate(a.endDate),
    formatSek(a.annualCost),
  ];
}

export function formatProjectRow(p: ProjectItem): string[] {
  return [
    p.id,
    oneLine(p.name ?? p.title, 40),
    dash(p.status),
    formatSek(p.budget),
    formatDate(p.startDate),
    formatDate(p.endDate),
  ];
}

export function formatComplianceRow(c: ComplianceRequirement): string[] {
  return [
    c.id,
    oneLine(c.name ?? c.title, 40),
    dash(c.category),
    dash(c.status),
    formatDate(c.nextDueDate),
  ];
}

export function incidentsCommand(): Command {
  return cooperativeCommand("incidents")
    .description("List incidents / fault reports (felanmälningar).")
    .option("--status <status>", "filter by status")
    .option("--priority <priority>", "filter by priority")
    .option("-q, --search <text>", "search incidents")
    .option("--limit <n>", "maximum number of incidents", parsePositiveInt)
    .action(async (flags: DataFlags & { status?: string; priority?: string; search?: string; limit?: number }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const items = await listIncidents(client, cooperativeId, {
        status: flags.status,
        priority: flags.priority,
        search: flags.search,
        limit: flags.limit,
      });
      if (flags.json) return printJson(items);
      if (items.length === 0) return void console.log("No incidents found.");
      console.log(renderTable(["ID", "Title", "Status", "Priority", "Created"], items.map(formatIncidentRow)));
    });
}

export function incidentCommand(): Command {
  return jsonCommand("incident")
    .description("Show details of one incident.")
    .argument("<id>", "incident ID (from 'brfmanager-cli incidents')", parseId)
    .action(async (id: string, flags: { json?: boolean }) => {
      const { client } = createContext();
      const detail = await getIncident(client, id);
      if (flags.json) return printJson(detail);
      console.log(
        keyValues([
          ["ID", String(detail.id ?? id)],
          ["Title", (detail.title ?? detail.subject) as string | undefined],
          ["Status", detail.status as string | undefined],
          ["Priority", detail.priority as string | undefined],
          ["Created", formatDate(detail.createdAt as string | undefined)],
        ]),
      );
    });
}

export function workOrdersCommand(): Command {
  return cooperativeCommand("work-orders")
    .description("List work orders (arbetsordrar).")
    .option("--status <status>", "filter by status")
    .option("--limit <n>", "maximum number of work orders", parsePositiveInt)
    .action(async (flags: DataFlags & { status?: string; limit?: number }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const items = await listWorkOrders(client, cooperativeId, { status: flags.status, limit: flags.limit });
      if (flags.json) return printJson(items);
      if (items.length === 0) return void console.log("No work orders found.");
      console.log(renderTable(["ID", "Title", "Status", "Supplier", "Due"], items.map(formatWorkOrderRow)));
    });
}

export function agreementsCommand(): Command {
  return cooperativeCommand("agreements")
    .description("List or search agreements (avtal).")
    .option("-q, --query <text>", "search agreements")
    .option("--limit <n>", "maximum number of agreements", parsePositiveInt)
    .action(async (flags: DataFlags & { query?: string; limit?: number }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const items = await searchAgreements(client, cooperativeId, { query: flags.query, limit: flags.limit });
      if (flags.json) return printJson(items);
      if (items.length === 0) return void console.log("No agreements found.");
      console.log(renderTable(["ID", "Name", "Supplier", "Status", "Ends", "Annual Cost"], items.map(formatAgreementRow)));
    });
}

export function agreementCommand(): Command {
  return jsonCommand("agreement")
    .description("Show details of one agreement.")
    .argument("<id>", "agreement ID (from 'brfmanager-cli agreements')", parseId)
    .action(async (id: string, flags: { json?: boolean }) => {
      const { client } = createContext();
      const detail = await getAgreementDetails(client, id);
      if (flags.json) return printJson(detail);
      console.log(
        keyValues([
          ["ID", String(detail.id ?? id)],
          ["Name", (detail.name ?? detail.title) as string | undefined],
          ["Supplier", (detail.supplierName ?? detail.vendor) as string | undefined],
          ["Status", detail.status as string | undefined],
          ["Ends", formatDate(detail.endDate as string | undefined)],
        ]),
      );
    });
}

export function projectsCommand(): Command {
  return cooperativeCommand("projects")
    .description("List projects for the cooperative.")
    .option("--status <status>", "filter by status")
    .option("-q, --search <text>", "search projects")
    .option("--limit <n>", "maximum number of projects", parsePositiveInt)
    .action(async (flags: DataFlags & { status?: string; search?: string; limit?: number }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const items = await listProjects(client, {
        cooperativeId,
        status: flags.status,
        search: flags.search,
        limit: flags.limit,
      });
      if (flags.json) return printJson(items);
      if (items.length === 0) return void console.log("No projects found.");
      console.log(renderTable(["ID", "Name", "Status", "Budget", "Start", "End"], items.map(formatProjectRow)));
    });
}

export function projectCommand(): Command {
  return cooperativeCommand("project")
    .description("Show details of one project.")
    .argument("<id>", "project ID (from 'brfmanager-cli projects')", parseId)
    .action(async (id: string, flags: DataFlags) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const detail = await getProjectDetails(client, cooperativeId, id);
      if (flags.json) return printJson(detail);
      console.log(
        keyValues([
          ["ID", String(detail.id ?? id)],
          ["Name", (detail.name ?? detail.title) as string | undefined],
          ["Status", detail.status as string | undefined],
          ["Start", formatDate(detail.startDate as string | undefined)],
          ["End", formatDate(detail.endDate as string | undefined)],
        ]),
      );
    });
}

export function parkingCommand(): Command {
  return cooperativeCommand("parking")
    .description("Show parking queues and spots overview.")
    .action(async (flags: DataFlags) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const data = await getParkingOverview(client, cooperativeId);
      printJson(data);
    });
}

export function complianceCommand(): Command {
  return cooperativeCommand("compliance")
    .description("List statutory compliance requirements (OVK, SBA, hiss, etc.).")
    .option("--category <category>", "filter by category")
    .option("--status <status>", "filter by status")
    .action(async (flags: DataFlags & { category?: string; status?: string }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const items = await listComplianceRequirements(client, cooperativeId, {
        category: flags.category,
        status: flags.status,
      });
      if (flags.json) return printJson(items);
      if (items.length === 0) return void console.log("No compliance requirements found.");
      console.log(renderTable(["ID", "Requirement", "Category", "Status", "Next Due"], items.map(formatComplianceRow)));
    });
}
