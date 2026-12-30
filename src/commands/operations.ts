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
import {
  type AgreementDetails,
  type AgreementItem,
  type ComplianceRequirement,
  type IncidentItem,
  type ProjectItem,
  type WorkOrderItem,
  extractObject,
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
    oneLine(i.title, 42),
    dash(i.status),
    dash(i.priority),
    formatDate(i.createdAt),
  ];
}

export function formatWorkOrderRow(w: WorkOrderItem): string[] {
  return [
    w.id,
    oneLine(w.subject, 40),
    dash(w.status),
    oneLine(w.supplierName, 28),
    formatDate(w.dueDate),
  ];
}

export function formatAgreementRow(a: AgreementItem): string[] {
  return [
    a.id,
    oneLine(a.supplierName, 36),
    oneLine(a.agreementType, 26),
    dash(a.status),
    formatDate(a.endDate),
    formatSek(a.yearlyCost),
  ];
}

export function formatProjectRow(p: ProjectItem): string[] {
  return [
    p.id,
    oneLine(p.title, 40),
    dash(p.status),
    dash(p.ownerName),
    oneLine(p.nextTaskTitle, 40),
  ];
}

export function formatComplianceRow(c: ComplianceRequirement): string[] {
  return [
    c.id,
    oneLine(c.name, 40),
    dash(c.category),
    dash(c.status),
    formatDate(c.nextInspectionDate),
  ];
}

export function incidentsCommand(): Command {
  return cooperativeCommand("incidents")
    .description("List incidents / fault reports (felanmälningar).")
    .option("--status <status>", "filter by status: open, assigned, waiting, resolved or dismissed")
    .option("--priority <priority>", "filter by priority: low, medium, high or urgent")
    .option("-q, --search <text>", "search incidents")
    .option("--limit <n>", "maximum number of incidents", parsePositiveInt)
    .action(async (flags: DataFlags & { status?: string; priority?: string; search?: string; limit?: number }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const items = await listIncidents(client, cooperativeId, {
        status: flags.status ? [flags.status] : undefined,
        priority: flags.priority ? [flags.priority] : undefined,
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
      const incident = extractObject<IncidentItem>(detail, "incident");
      console.log(
        keyValues([
          ["ID", incident.id],
          ["Title", incident.title],
          ["Status", incident.status],
          ["Priority", incident.priority],
          ["Category", incident.category],
          ["Location", incident.locationText],
          ["Created", formatDate(incident.createdAt)],
          ["Description", incident.description],
        ]),
      );
    });
}

export function workOrdersCommand(): Command {
  return cooperativeCommand("work-orders")
    .description("List work orders (arbetsordrar).")
    .option("--status <status>", "filter by status: draft, sent, in_progress, completed, closed or cancelled")
    .option("--limit <n>", "maximum number of work orders", parsePositiveInt)
    .action(async (flags: DataFlags & { status?: string; limit?: number }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const items = await listWorkOrders(client, cooperativeId, {
        status: flags.status ? [flags.status] : undefined,
        limit: flags.limit,
      });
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
      console.log(renderTable(["ID", "Supplier", "Type", "Status", "Ends", "Yearly Cost"], items.map(formatAgreementRow)));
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
      const agreement = extractObject<AgreementDetails>(detail, "agreement");
      console.log(
        keyValues([
          ["ID", agreement.id],
          ["Supplier", agreement.supplierName],
          ["Type", agreement.agreementType],
          ["Status", agreement.status],
          ["Starts", formatDate(agreement.startDate)],
          ["Ends", formatDate(agreement.endDate)],
          ["Notice (months)", agreement.noticePeriodMonths],
          ["Yearly cost", formatSek(agreement.yearlyCost)],
          ["Notes", agreement.notes],
        ]),
      );
    });
}

export function projectsCommand(): Command {
  return cooperativeCommand("projects")
    .description("List projects for the cooperative.")
    .option("--status <status>", "filter by status: planned, in_progress, waiting, completed or cancelled")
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
      console.log(renderTable(["ID", "Title", "Status", "Owner", "Next Task"], items.map(formatProjectRow)));
    });
}

export function projectCommand(): Command {
  return cooperativeCommand("project")
    .description("Show details of one project.")
    .argument("<id>", "project ID (from 'brfmanager-cli projects')", parseId)
    .action(async (id: string, flags: DataFlags) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const project = await getProjectDetails(client, cooperativeId, id);
      if (flags.json) return printJson(project);
      console.log(
        keyValues([
          ["ID", project.id],
          ["Title", project.title],
          ["Status", project.status],
          ["Owner", project.ownerName],
          ["Property", project.propertyName],
          ["Next step", project.checkpointTitle],
          ["Next step due", formatDate(project.checkpointDueAt)],
          ["Description", project.description],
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
    .option("--status <status>", "filter by status: ok, warning, critical or unknown")
    .action(async (flags: DataFlags & { category?: string; status?: string }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const items = await listComplianceRequirements(client, cooperativeId, {
        category: flags.category,
        status: flags.status,
      });
      if (flags.json) return printJson(items);
      if (items.length === 0) return void console.log("No compliance requirements found.");
      console.log(renderTable(["ID", "Requirement", "Category", "Status", "Next Inspection"], items.map(formatComplianceRow)));
    });
}
