import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Command } from "commander";
import { afterEach, describe, expect, it, vi } from "vitest";
import { extractList, extractObject } from "../src/api/models.js";
import { boardCommand, meetingCommand } from "../src/commands/board.js";
import { cooperativeDetailCommand, meCommand } from "../src/commands/cooperatives.js";
import { documentsCommand, downloadCommand } from "../src/commands/documents.js";
import { budgetsCommand, incomeStatementCommand, loansCommand } from "../src/commands/economy.js";
import { actionsCommand, plansCommand } from "../src/commands/maintenance.js";
import {
  agreementCommand,
  agreementsCommand,
  complianceCommand,
  incidentCommand,
  incidentsCommand,
  projectCommand,
  projectsCommand,
  workOrdersCommand,
} from "../src/commands/operations.js";
import { areasCommand, buildingsCommand, componentsCommand, propertiesCommand } from "../src/commands/property.js";
import { taskCommand, tasksCommand } from "../src/commands/tasks.js";
import { createMockFetch, jsonResponse, mcpToolOk, type RecordedCall, withTempDir } from "./helpers.js";

/** Runs a command against a mock server that answers every tool call with `data`. */
async function run(
  command: Command,
  args: string[],
  data: unknown,
  other: (call: RecordedCall) => Response = () => jsonResponse({}, 404),
) {
  const lines: string[] = [];
  const toolArgs: Record<string, unknown>[] = [];
  const { fetch, calls } = createMockFetch((call) => {
    if (!call.url.endsWith("/api/mcp")) return other(call);
    const body = JSON.parse(call.body!) as { id: number; method: string; params: { arguments: Record<string, unknown> } };
    if (body.method === "initialize") return jsonResponse({ jsonrpc: "2.0", id: body.id, result: {} });
    toolArgs.push(body.params.arguments);
    return jsonResponse(mcpToolOk(body.id, data));
  });
  await withTempDir(async (dir) => {
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv("XDG_CONFIG_HOME", dir);
    vi.stubEnv("BRFMANAGER_TOKEN", "tok");
    vi.stubEnv("BRFMANAGER_COOPERATIVE_ID", "coop");
    vi.stubEnv("BRFMANAGER_BASE_URL", "https://www.brfmanager.se");
    vi.spyOn(console, "log").mockImplementation((line: string) => void lines.push(line));
    await command.parseAsync(args, { from: "user" });
  });
  return { output: lines.join("\n"), args: toolArgs[0], calls };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

// Field names follow each tool's published outputSchema (docs/api.md).
describe("command output matches the server's response shapes", () => {
  const cases: [string, () => Command, string[], unknown, string[]][] = [
    ["me", meCommand, [], { success: true, user: { id: "u", name: "Anna", email: "a@b.se", phone: "070" } }, ["Anna", "a@b.se", "070"]],
    ["cooperative", cooperativeDetailCommand, [], { cooperative: { id: "c", name: "Brf Eken", orgNumber: 7696000001, numberOfApartments: 24 } }, ["Brf Eken", "7696000001", "24"]],
    ["board", boardCommand, [], { boardMembers: [{ userId: "u", role: "chair", name: "Anna", email: "a@b.se" }] }, ["Anna", "chair", "a@b.se"]],
    ["meeting", meetingCommand, ["m"], { meeting: { id: "m", title: "Möte 3", meetingDate: "2026-03-10T12:00:00Z", status: "done", actions: [{ id: "a", title: "Ring hissfirman", status: "todo", responsibleName: "Anna" }] } }, ["Möte 3", "2026-03-10", "Ring hissfirman", "Anna"]],
    ["documents", documentsCommand, [], { documents: [{ id: "d", fileName: "x.pdf", originalName: "Stadgar.pdf", documentCategory: "bylaws", year: 2025 }] }, ["Stadgar.pdf", "bylaws", "2025"]],
    ["tasks", tasksCommand, [], { tasks: [{ id: "t", title: "Byt lås", status: "todo", priority: "high", dueAt: "2026-04-10T12:00:00Z", assigneeName: "Anna" }] }, ["Byt lås", "high", "2026-04-10", "Anna"]],
    ["task", taskCommand, ["t"], { task: { id: "t", title: "Byt lås", description: "Port B", dueAt: "2026-04-10T12:00:00Z" } }, ["Byt lås", "Port B", "2026-04-10"]],
    ["plans", plansCommand, [], { plans: [{ id: "p", name: "Plan", startDate: "2026-01-01", endDate: "2056-12-31", isActive: false }] }, ["Plan", "2026–2056", "no"]],
    ["actions", actionsCommand, ["p"], { actions: [{ id: "a", actionType: "Byte", componentName: "Tak", plannedDate: "2028-06-01", status: "planned", estimatedCost: 500 }] }, ["2028", "Byte", "Tak", "500 kr"]],
    ["loans", loansCommand, [], { loans: [{ id: "l", lender: "SBAB", principal: 900, interestRate: 3.5, maturityDate: "2027-05-10T12:00:00Z" }] }, ["SBAB", "900 kr", "3.5%", "2027-05-10"]],
    ["budgets", budgetsCommand, [], { budgets: [{ id: "b", year: 2026, fiscalYearLabel: "2026/27", annualFees: 100, annualRentalResidential: 20, annualRentalCommercial: 3, annualOtherIncome: 0, annualOperatingOpex: 50, annualAdminOpex: 6 }] }, ["2026/27", "123 kr", "56 kr"]],
    ["properties", propertiesCommand, [], { properties: [{ id: "p", name: "Eken 1", designation: "Eken 1:1", address: "Ekv. 1", city: "Solna" }] }, ["Eken 1:1", "Ekv. 1", "Solna"]],
    ["buildings", buildingsCommand, [], { buildings: [{ id: "b", name: "Hus A", addresses: [{ id: "1", address: "Ekv. 1" }, { id: "2", address: "Ekv. 3" }] }] }, ["Hus A", "Ekv. 1, Ekv. 3"]],
    ["areas", areasCommand, [], { areas: [{ id: "a", name: "Lgh 1101", objectType: "apartment", floor: "BV", rooms: 3, sizeSqm: 71.5 }] }, ["Lgh 1101", "apartment", "BV", "71.5"]],
    ["components", componentsCommand, [], { components: [{ id: "c", name: "Fönster", status: "active", units: 12, unitType: "piece", installedAt: "1998-06-15T12:00:00Z" }] }, ["Fönster", "active", "12 piece", "1998-06-15"]],
    ["incident", incidentCommand, ["i"], { incident: { id: "i", title: "Läcka", category: "water", locationText: "Källare", description: "Droppar" } }, ["Läcka", "water", "Källare", "Droppar"]],
    ["work-orders", workOrdersCommand, [], { workOrders: [{ id: "w", subject: "Laga dörr", status: "sent", supplierName: "Lås AB", dueDate: null, createdAt: "2026-01-15T12:00:00Z" }] }, ["Laga dörr", "sent", "Lås AB"]],
    ["agreements", agreementsCommand, [], { agreements: [{ id: "a", supplierName: "Hiss AB", agreementType: "service", yearlyCost: 800 }] }, ["Hiss AB", "service", "800 kr"]],
    ["agreement", agreementCommand, ["a"], { agreement: { id: "a", supplierName: "Hiss AB", agreementType: "service", noticePeriodMonths: 9 } }, ["Hiss AB", "service", "9"]],
    ["projects", projectsCommand, [], { projects: [{ id: "p", title: "Stambyte", status: "planned", ownerName: "Anna", nextTaskTitle: "Offert" }] }, ["Stambyte", "planned", "Anna", "Offert"]],
    ["project", projectCommand, ["p"], { id: "p", title: "Stambyte", ownerName: "Anna", checkpointTitle: "Offert" }, ["Stambyte", "Anna", "Offert"]],
    ["compliance", complianceCommand, [], { requirements: [{ id: "r", name: "OVK", category: "ventilation", status: "ok", nextInspectionDate: "2027-02-10T12:00:00Z" }] }, ["OVK", "ventilation", "2027-02-10"]],
  ];

  it.each(cases)("%s", async (_name, command, args, data, expected) => {
    const output = (await run(command(), args, data)).output.replaceAll("\u00a0", " ");
    for (const text of expected) expect(output).toContain(text);
  });
});

describe("list output", () => {
  const rows = [{ id: "x" }];

  it("--json prints the server's whole response", async () => {
    const data = { cooperativeId: "coop", totalCount: 130, hasMore: true, incidents: rows };
    expect(JSON.parse((await run(incidentsCommand(), ["--json"], data)).output)).toEqual(data);
  });

  it.each([
    ["hasMore", incidentsCommand, [], { incidents: rows, hasMore: true, totalCount: 130 }, "Showing 1 of 130"],
    ["pagination", actionsCommand, ["p"], { actions: rows, pagination: { hasNextPage: true, totalCount: 80 } }, "Showing 1 of 80"],
    ["truncated", projectsCommand, [], { projects: rows, truncated: true }, "Showing 1; there are more"],
  ] as [string, () => Command, string[], unknown, string][])("notes a list cut off by the server (%s)", async (_name, command, args, data, note) => {
    expect((await run(command(), args, data)).output).toContain(note);
  });

  it("adds no note to a complete list", async () => {
    const data = { incidents: rows, hasMore: false, totalCount: 1 };
    expect((await run(incidentsCommand(), [], data)).output).not.toContain("Showing");
  });
});

describe("tool arguments match the server's input types", () => {
  it("sends incident and work-order filters as arrays", async () => {
    const incidents = await run(incidentsCommand(), ["--status", "open", "--priority", "high"], { incidents: [] });
    expect(incidents.args).toEqual({ cooperativeId: "coop", status: ["open"], priority: ["high"] });
    const orders = await run(workOrdersCommand(), ["--status", "sent"], { workOrders: [] });
    expect(orders.args).toEqual({ cooperativeId: "coop", status: ["sent"] });
  });

  it("sends the financial year ID as a number", async () => {
    expect((await run(incomeStatementCommand(), ["--year-id", "7"], {})).args).toEqual({ cooperativeId: "coop", financialYearId: 7 });
  });
});

describe("download", () => {
  it("saves the nested document without sending the bearer token to storage", async () => {
    await withTempDir(async (dir) => {
      const dest = path.join(dir, "out.pdf");
      const url = "https://storage.example.test/file?sig=1";
      const { args, calls } = await run(
        downloadCommand(),
        ["doc-1", "-o", dest],
        { cooperativeId: "coop", document: { id: "doc-1", fileName: "x.pdf", downloadUrl: url } },
        () => new Response("PDF"),
      );
      expect(await readFile(dest, "utf8")).toBe("PDF");
      expect(args).toMatchObject({ documentId: "doc-1", includeText: false });
      expect(calls.at(-1)?.url).toBe(url);
      expect(calls.at(-1)?.headers.has("authorization")).toBe(false);
    });
  });

  it("overwrites an existing file only when -o names it", async () => {
    await withTempDir(async (dir) => {
      const cwd = process.cwd();
      const file = path.join(dir, "x.pdf");
      await writeFile(file, "mine");
      const doc = { document: { id: "doc-1", fileName: "x.pdf", downloadUrl: "https://storage.example.test/x" } };
      process.chdir(dir);
      try {
        await expect(run(downloadCommand(), ["doc-1"], doc, () => new Response("PDF"))).rejects.toThrow(/'x.pdf' already exists/);
        expect(await readFile(file, "utf8")).toBe("mine");
        await run(downloadCommand(), ["doc-1", "-o", "x.pdf"], doc, () => new Response("PDF"));
        expect(await readFile(file, "utf8")).toBe("PDF");
      } finally {
        process.chdir(cwd);
      }
    });
  });

  it("reports an unknown document", async () => {
    await expect(run(downloadCommand(), ["doc-1"], { document: null })).rejects.toThrow(/No document with ID 'doc-1'/);
  });
});

describe("unexpected responses", () => {
  it("throws instead of looking like empty data", async () => {
    expect(extractList({ loans: [] }, "loans")).toEqual([]);
    for (const value of [{ other: [1] }, { loans: null }, [1], "text", null]) {
      expect(() => extractList(value, "loans")).toThrow(/'loans' is missing/);
    }
    expect(() => extractObject({ id: "t" }, "task")).toThrow(/'task' is missing/);
    await expect(run(loansCommand(), [], { lån: [] })).rejects.toThrow(/Unexpected response/);
  });
});
