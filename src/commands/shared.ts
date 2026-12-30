import { Command, InvalidArgumentError } from "commander";
import { styleText } from "node:util";
import { type BrfManagerContext, createContext } from "../context.js";
import { searchCooperatives } from "../api/brfmanager.js";
import type { ListResult } from "../api/models.js";
import { renderTable } from "../output.js";
import { redactSensitive } from "../redact.js";

export function parsePositiveInt(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new InvalidArgumentError("Must be a positive integer.");
  return n;
}

/** BRF Manager IDs are UUIDs (or opaque string IDs); reject whitespace/empty. */
export function parseId(value: string): string {
  const v = value.trim();
  if (!v || /\s/.test(v)) throw new InvalidArgumentError(`'${value}' is not a valid ID.`);
  return v;
}

export interface DataFlags {
  cooperative?: string;
  json?: boolean;
}

/** A command that reads one cooperative's data: adds `-c/--cooperative` and `--json`. */
export function cooperativeCommand(name: string): Command {
  return jsonCommand(name).option(
    "-c, --cooperative <id>",
    "cooperative ID (default: $BRFMANAGER_COOPERATIVE_ID, then the one chosen with 'brfmanager-cli use', then your only cooperative)",
    parseId,
  );
}

/** A command with `--json`. */
export function jsonCommand(name: string): Command {
  return new Command(name).option("--json", "print the raw API response as JSON");
}

/**
 * The cooperative to read: --cooperative, then $BRFMANAGER_COOPERATIVE_ID, then the one saved with `use`,
 * then the user's only cooperative. With several and none chosen, lists them and asks the user to pick one.
 */
export async function resolveCooperativeId(ctx: BrfManagerContext, flag?: string): Promise<string> {
  if (flag) return flag;
  if (ctx.options.envCooperativeId) return ctx.options.envCooperativeId;
  const session = await ctx.store.get();
  if (session?.cooperativeId) return session.cooperativeId;
  const { items: coops } = await searchCooperatives(ctx.client, { limit: 50 });
  if (coops.length === 1) return coops[0]!.id;
  if (coops.length === 0) throw new Error("Your account does not have access to any cooperative.");
  const list = coops.map((c) => `  ${c.id}  ${c.name ?? "(unnamed)"}`).join("\n");
  throw new Error(`You have access to several cooperatives; pick one with --cooperative or 'brfmanager-cli use <id>':\n${list}`);
}

/** Context plus the cooperative the command should read. */
export async function cooperativeContext(flags: DataFlags): Promise<BrfManagerContext & { cooperativeId: string }> {
  const ctx = createContext();
  return { ...ctx, cooperativeId: await resolveCooperativeId(ctx, flags.cooperative) };
}

/** Prints JSON with tokens and other secrets blanked (see src/redact.ts). */
export function printJson(value: unknown): void {
  console.log(JSON.stringify(redactSensitive(value), null, 2));
}

/** Prints a list: with `json` the server's whole response, otherwise a table or `empty`. */
export function printList<T>(
  list: ListResult<T>,
  json: boolean | undefined,
  empty: string,
  headers: string[],
  toRow: (item: T) => string[],
): void {
  if (json) return printJson(list.raw);
  if (list.items.length === 0) return void console.log(empty);
  console.log(renderTable(headers, list.items.map(toRow)));
  const note = moreResultsNote(list);
  if (note) hint(note);
}

/** A note when the server says it cut the list off, or null. Tools report this in one of three ways. */
function moreResultsNote(list: ListResult<unknown>): string | null {
  const raw = list.raw as {
    hasMore?: boolean;
    truncated?: boolean;
    totalCount?: number;
    pagination?: { hasNextPage?: boolean; totalCount?: number };
  };
  if (!raw.hasMore && !raw.truncated && !raw.pagination?.hasNextPage) return null;
  const total = raw.pagination?.totalCount ?? raw.totalCount;
  const shown = `Showing ${list.items.length}${typeof total === "number" ? ` of ${total}` : ""}`;
  return `${shown}; there are more. Use --limit to show more.`;
}

/** `-` for null, undefined and empty strings. */
export function dash(value: string | number | boolean | null | undefined): string {
  return value === null || value === undefined || value === "" ? "-" : String(value);
}

/** Aligned `Label:  value` lines; rows with an empty value are left out. */
export function keyValues(rows: [string, string | number | null | undefined][]): string {
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== "");
  const width = Math.max(0, ...shown.map(([k]) => k.length));
  return shown.map(([k, v]) => `${styleText("bold", `${k}:`.padEnd(width + 1))}  ${v}`).join("\n");
}

const timeFormat = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const dateFormat = new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit" });
const sekFormat = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 0 });

function toDate(value: string | number | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatTime(value: string | number | null | undefined): string {
  const d = toDate(value);
  return d ? timeFormat.format(d) : "-";
}

export function formatDate(value: string | number | null | undefined): string {
  const d = toDate(value);
  return d ? dateFormat.format(d) : "-";
}

export function formatSek(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  return `${sekFormat.format(value)} kr`;
}

export function oneLine(text: string | null | undefined, max = 60): string {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  if (!flat) return "-";
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export function hint(text: string): void {
  console.log(styleText("gray", text));
}
