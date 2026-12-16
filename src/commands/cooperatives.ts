import { Command } from "commander";
import { createContext } from "../context.js";
import { getCooperativeOverview, getUserProfile, getYearOverview, searchCooperatives } from "../api/brfmanager.js";
import type { CooperativeSummary } from "../api/models.js";
import { renderTable } from "../output.js";
import {
  type DataFlags,
  cooperativeCommand,
  cooperativeContext,
  dash,
  jsonCommand,
  keyValues,
  oneLine,
  parsePositiveInt,
  printJson,
} from "./shared.js";

export function formatCooperativeRow(c: CooperativeSummary): string[] {
  return [
    c.id,
    oneLine(c.name, 40),
    dash(c.orgNumber ?? c.organizationNumber),
    dash(c.city ?? c.municipality),
    dash(c.apartmentsCount),
  ];
}

export function meCommand(): Command {
  return jsonCommand("me")
    .description("Show your BRF Manager user profile.")
    .action(async (flags: { json?: boolean }) => {
      const { client } = createContext();
      const profile = await getUserProfile(client);
      if (flags.json) return printJson(profile);
      console.log(
        keyValues([
          ["Name", profile.fullName ?? profile.name],
          ["Email", profile.email],
          ["Phone", profile.phone],
          ["Role", profile.role],
          ["ID", profile.id],
        ]),
      );
    });
}

export function cooperativesCommand(): Command {
  return jsonCommand("cooperatives")
    .description("List cooperatives (föreningar) you have access to.")
    .option("-q, --query <text>", "search by cooperative name or org number")
    .option("--limit <n>", "maximum number of results", parsePositiveInt)
    .action(async (flags: { query?: string; limit?: number; json?: boolean }) => {
      const { client } = createContext();
      const coops = await searchCooperatives(client, { query: flags.query, limit: flags.limit });
      if (flags.json) return printJson(coops);
      if (coops.length === 0) {
        console.log("No cooperatives found.");
        return;
      }
      console.log(
        renderTable(
          ["ID", "Name", "Org.nr", "City", "Apartments"],
          coops.map(formatCooperativeRow),
        ),
      );
    });
}

export function cooperativeDetailCommand(): Command {
  return cooperativeCommand("cooperative")
    .description("Show an overview of the selected cooperative.")
    .action(async (flags: DataFlags) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const overview = await getCooperativeOverview(client, cooperativeId);
      if (flags.json) return printJson(overview);
      const coop = (overview.cooperative as Record<string, unknown> | undefined) ?? overview;
      console.log(
        keyValues([
          ["ID", String(coop.id ?? cooperativeId)],
          ["Name", coop.name as string | undefined],
          ["Org.nr", (coop.orgNumber ?? coop.organizationNumber) as string | undefined],
          ["Address", coop.address as string | undefined],
          ["City", (coop.city ?? coop.municipality) as string | undefined],
          ["Apartments", coop.apartmentsCount as number | undefined],
        ]),
      );
    });
}

export function yearOverviewCommand(): Command {
  return cooperativeCommand("year-overview")
    .description("Show the annual plan / year wheel overview for the cooperative.")
    .option("--year <year>", "filter by calendar year", parsePositiveInt)
    .option("--status <status>", "filter by status")
    .option("--limit <n>", "maximum number of items", parsePositiveInt)
    .action(async (flags: DataFlags & { year?: number; status?: string; limit?: number }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const data = await getYearOverview(client, cooperativeId, {
        year: flags.year,
        status: flags.status,
        limit: flags.limit,
      });
      printJson(data);
    });
}
