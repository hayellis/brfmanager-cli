import { Command } from "commander";
import { listAreas, listBuildings, listComponents, listProperties } from "../api/brfmanager.js";
import type { AreaItem, BuildingItem, ComponentItem, PropertyItem } from "../api/models.js";
import { renderTable } from "../output.js";
import {
  type DataFlags,
  cooperativeCommand,
  cooperativeContext,
  dash,
  oneLine,
  parseId,
  parsePositiveInt,
  printJson,
} from "./shared.js";

export function formatPropertyRow(p: PropertyItem): string[] {
  return [p.id, oneLine(p.name ?? p.designation, 36), dash(p.municipality), oneLine(p.address, 36)];
}

export function formatBuildingRow(b: BuildingItem): string[] {
  return [b.id, oneLine(b.name, 34), oneLine(b.address, 36), dash(b.buildYear), dash(b.totalArea)];
}

export function formatAreaRow(a: AreaItem): string[] {
  return [a.id, oneLine(a.name ?? a.designation, 34), dash(a.kind ?? a.objectType), dash(a.areaSqm)];
}

export function formatComponentRow(c: ComponentItem): string[] {
  return [c.id, oneLine(c.name, 36), dash(c.category), oneLine(c.buildingName, 26), dash(c.condition), dash(c.installedAtYear)];
}

export function propertiesCommand(): Command {
  return cooperativeCommand("properties")
    .description("List properties (fastigheter) of the cooperative.")
    .action(async (flags: DataFlags) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const items = await listProperties(client, cooperativeId);
      if (flags.json) return printJson(items);
      if (items.length === 0) return void console.log("No properties found.");
      console.log(renderTable(["ID", "Designation", "Municipality", "Address"], items.map(formatPropertyRow)));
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
      console.log(renderTable(["ID", "Name", "Address", "Built", "Area (m²)"], items.map(formatBuildingRow)));
    });
}

export function areasCommand(): Command {
  return cooperativeCommand("areas")
    .description("List areas / apartments / premises (ytor & objekt) of the cooperative.")
    .option("--building <id>", "filter by building ID", parseId)
    .option("--kind <kind>", "filter by area kind")
    .action(async (flags: DataFlags & { building?: string; kind?: string }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const items = await listAreas(client, cooperativeId, { buildingId: flags.building, kind: flags.kind });
      if (flags.json) return printJson(items);
      if (items.length === 0) return void console.log("No areas found.");
      console.log(renderTable(["ID", "Name", "Kind", "Area (m²)"], items.map(formatAreaRow)));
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
        renderTable(["ID", "Name", "Category", "Building", "Condition", "Installed"], items.map(formatComponentRow)),
      );
    });
}
