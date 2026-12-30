import { Command } from "commander";
import { createContext } from "../context.js";
import { getCooperativeOverview, getUserProfile, getYearOverview, searchCooperatives } from "../api/brfmanager.js";
import { type CooperativeOverview, type CooperativeSummary, type UserProfile, extractObject } from "../api/models.js";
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
    dash(c.orgNumber),
    dash(c.orgType),
    dash(c.city),
  ];
}

export function meCommand(): Command {
  return jsonCommand("me")
    .description("Show your BRF Manager user profile.")
    .action(async (flags: { json?: boolean }) => {
      const { client } = createContext();
      const profile = await getUserProfile(client);
      if (flags.json) return printJson(profile);
      const user = extractObject<UserProfile>(profile, "user");
      console.log(
        keyValues([
          ["Name", user.name],
          ["Email", user.email],
          ["Phone", user.phone],
          ["ID", user.id],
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
          ["ID", "Name", "Org.nr", "Type", "City"],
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
      const coop = extractObject<CooperativeOverview>(overview, "cooperative");
      console.log(
        keyValues([
          ["ID", coop.id],
          ["Name", coop.name],
          ["Org.nr", coop.orgNumber],
          ["Type", coop.orgType],
          ["Address", coop.address],
          ["City", coop.city],
          ["Apartments", coop.numberOfApartments],
          ["Properties", coop.numberOfProperties],
          ["Status", coop.status],
        ]),
      );
    });
}

export function yearOverviewCommand(): Command {
  return cooperativeCommand("year-overview")
    .description("Show the annual plan / year wheel overview for the cooperative.")
    .option("--year <year>", "filter by calendar year", parsePositiveInt)
    .option("--status <status>", "filter by status: planned, in_progress, blocked, done or deadline")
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
