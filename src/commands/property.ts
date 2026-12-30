import { Command } from "commander";
import { listAreas, listBuildings, listComponents, listProperties } from "../api/brfmanager.js";
import type { AreaItem, BuildingItem, ComponentItem, PropertyItem } from "../api/models.js";
import { renderTable } from "../output.js";
import {
  type DataFlags,
  cooperativeCommand,
  cooperativeContext,
  dash,
  formatDate,
  oneLine,
  parseId,
  parsePositiveInt,
  printJson,
} from "./shared.js";

export function formatPropertyRow(p: PropertyItem): string[] {
  return [p.id, oneLine(p.name, 34), dash(p.designation), oneLine(p.address, 36), dash(p.city)];
}

export function formatBuildingRow(b: BuildingItem): string[] {
  const address = b.streetAddress ?? b.addresses?.map((a) => a.address).join(", ");
  return [b.id, oneLine(b.name, 34), oneLine(address, 48), dash(b.city)];
}

export function formatAreaRow(a: AreaItem): string[] {
  return [a.id, oneLine(a.name, 34), dash(a.objectType), dash(a.floor), dash(a.rooms), dash(a.sizeSqm)];
}

export function formatComponentRow(c: ComponentItem): string[] {
  const units = typeof c.units === "number" ? `${c.units} ${c.unitType ?? ""}`.trim() : "-";
  return [c.id, oneLine(c.name, 36), dash(c.status), units, formatDate(c.installedAt), formatDate(c.lastMaintenanceAt)];
}

export function propertiesCommand(): Command {
  return cooperativeCommand("properties")
    .description("List properties (fastigheter) of the cooperative.")
    .action(async (flags: DataFlags) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const items = await listProperties(client, cooperativeId);
      if (flags.json) return printJson(items);
      if (items.length === 0) return void console.log("No properties found.");
      console.log(renderTable(["ID", "Name", "Designation", "Address", "City"], items.map(formatPropertyRow)));
    });
}

export function buildingsCommand(): Command {
  return cooperativeCommand("buildings")
    .description("List buildings (byggnader) of the cooperative.")
    .action(async (flags: DataFlags) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const items = await listBuildings(client, cooperativeId);
      if (flags.json) return printJson(items);
      if (items.length === 0) return void console.log("No buildings found.");
      console.log(renderTable(["ID", "Name", "Address", "City"], items.map(formatBuildingRow)));
    });
}

export function areasCommand(): Command {
  return cooperativeCommand("areas")
    .description("List areas / apartments / premises (ytor & objekt) of the cooperative.")
    .option("--building <id>", "filter by building ID", parseId)
    .option("--kind <kind>", "filter by kind: places, objects or all")
    .action(async (flags: DataFlags & { building?: string; kind?: string }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const items = await listAreas(client, cooperativeId, { buildingId: flags.building, kind: flags.kind });
      if (flags.json) return printJson(items);
      if (items.length === 0) return void console.log("No areas found.");
      console.log(renderTable(["ID", "Name", "Type", "Floor", "Rooms", "Area (m²)"], items.map(formatAreaRow)));
    });
}

export function componentsCommand(): Command {
  return cooperativeCommand("components")
    .description("List building components (komponenter) of the cooperative.")
    .option("--building <id>", "filter by building ID", parseId)
    .option("-q, --query <text>", "search components by name")
    .option("--limit <n>", "maximum number of components", parsePositiveInt)
    .action(async (flags: DataFlags & { building?: string; query?: string; limit?: number }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const items = await listComponents(client, cooperativeId, {
        buildingId: flags.building,
        searchQuery: flags.query,
        limit: flags.limit,
      });
      if (flags.json) return printJson(items);
      if (items.length === 0) return void console.log("No components found.");
      console.log(
        renderTable(["ID", "Name", "Status", "Units", "Installed", "Last Maintained"], items.map(formatComponentRow)),
      );
    });
}
