import { Command, InvalidArgumentError } from "commander";
import { readFile } from "node:fs/promises";
import { createContext } from "../context.js";
import { renderTable } from "../output.js";
import { oneLine, parseId, resolveCooperativeId } from "./shared.js";

interface McpFlags {
  field: [string, unknown][];
  input?: string;
  cooperative?: string;
  list?: boolean;
  raw?: boolean;
}

/** `key=value` -> [key, value]; the value may itself contain `=`. */
export function parseKeyValue(input: string): [string, string] {
  const sep = input.indexOf("=");
  if (sep <= 0) throw new InvalidArgumentError(`Expected key=value, got '${input}'.`);
  return [input.slice(0, sep), input.slice(sep + 1)];
}

/** Field values are typed like JSON when they parse as a number, boolean, null, array or object. */
export function parseFieldValue(value: string): unknown {
  if (/^(-?\d+(\.\d+)?|true|false|null)$/.test(value) || /^[[{]/.test(value)) {
    try {
      return JSON.parse(value);
    } catch {
      // fall through: keep the string
    }
  }
  return value;
}

/** Replaces `{cooperative}`, looking it up only when used. */
export async function fillPlaceholders(text: string, cooperativeId: () => Promise<string>): Promise<string> {
  if (!text.includes("{cooperative}")) return text;
  return text.replaceAll("{cooperative}", await cooperativeId());
}

const collect =
  <T>(parse: (v: string) => T) =>
  (value: string, previous: T[]) => [...previous, parse(value)];

export function mcpCommand(): Command {
  return new Command("mcp")
    .description("Call any BRF Manager MCP tool directly (/api/mcp) or list available tools.")
    .argument("[tool]", "MCP tool name, e.g. 'get_cooperative_overview' (omit with --list)")
    .option("--list", "list all tools advertised by BRF Manager's MCP server")
    .option(
      "-f, --field <key=value>",
      "tool argument; numbers, booleans, null, arrays and objects are typed ({cooperative} is replaced). Repeatable",
      collect((v) => {
        const [k, raw] = parseKeyValue(v);
        return [k, parseFieldValue(raw)] as [string, unknown];
      }),
      [],
    )
    .option("--input <file>", "read JSON tool arguments from a file ('-' for stdin)")
    .option("-c, --cooperative <id>", "cooperative ID for {cooperative}", parseId)
    .option("--raw", "print compact JSON without pretty-printing")
    .addHelpText(
      "after",
      `
Examples:
  $ brfmanager-cli mcp --list
  $ brfmanager-cli mcp search_cooperatives -f limit=10
  $ brfmanager-cli mcp get_cooperative_overview -f cooperativeId={cooperative}
  $ brfmanager-cli mcp get_active_k3_register -f cooperativeId={cooperative}`,
    )
    .action(async (tool: string | undefined, flags: McpFlags) => {
      const ctx = createContext();
      if (flags.list) {
        const tools = await ctx.client.listTools();
        if (flags.raw) {
          console.log(JSON.stringify(tools));
          return;
        }
        if (tools.length === 0) {
          console.log("No tools returned.");
          return;
        }
        console.log(
          renderTable(
            ["Tool", "Description"],
            tools.map((t) => [t.name, oneLine(t.description, 80)]),
          ),
        );
        return;
      }

      if (!tool) throw new InvalidArgumentError("Specify a tool name or pass --list.");
      if (flags.input !== undefined && flags.field.length > 0) {
        throw new InvalidArgumentError("Use either --input or --field, not both.");
      }

      let coopPromise: Promise<string> | undefined;
      const fill = (text: string) =>
        fillPlaceholders(text, () => (coopPromise ??= resolveCooperativeId(ctx, flags.cooperative)));

      let args: Record<string, unknown> = {};
      if (flags.input !== undefined) {
        const rawText = await fill(flags.input === "-" ? await readStdin() : await readFile(flags.input, "utf8"));
        let parsed: unknown;
        try {
          parsed = JSON.parse(rawText);
        } catch (err) {
          throw new InvalidArgumentError(`--input is not valid JSON: ${(err as Error).message}`);
        }
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new InvalidArgumentError("--input must be a JSON object.");
        }
        args = parsed as Record<string, unknown>;
      } else if (flags.field.length > 0) {
        args = JSON.parse(await fill(JSON.stringify(Object.fromEntries(flags.field)))) as Record<string, unknown>;
      }

      const result = await ctx.client.callTool(tool, args);
      if (typeof result === "string") {
        console.log(result);
      } else {
        console.log(flags.raw ? JSON.stringify(result) : JSON.stringify(result, null, 2));
      }
    });
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}
