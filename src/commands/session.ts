import { Command } from "commander";
import { styleText } from "node:util";
import { createContext } from "../context.js";
import { formatUtc } from "../output.js";
import { getConnectionStatus, searchCooperatives } from "../api/brfmanager.js";
import { jwtExpiresAt, parseJwtMetadata, type StoredSession } from "../auth/sessionStore.js";
import { BrfManagerAuthError } from "../auth/errors.js";
import { keyValues, parseId, printJson } from "./shared.js";

export interface SessionStatus {
  loggedIn: boolean;
  userId: string | null;
  email: string | null;
  cooperativeId: string | null;
  hasRefreshToken: boolean;
  issuedAt: string | null;
  expiresAt: string | null;
  updatedAt: string | null;
}

export function describeSession(session: StoredSession): SessionStatus {
  const meta = parseJwtMetadata(session.accessToken);
  const jwtExp = jwtExpiresAt(meta);
  return {
    loggedIn: true,
    userId: session.userId ?? null,
    email: session.email ?? (typeof meta?.email === "string" ? meta.email : null),
    cooperativeId: session.cooperativeId ?? null,
    hasRefreshToken: Boolean(session.refreshToken),
    issuedAt: typeof meta?.iat === "number" ? new Date(meta.iat * 1000).toISOString() : null,
    expiresAt: session.expiresAt ?? (jwtExp ? jwtExp.toISOString() : null),
    updatedAt: session.updatedAt ?? null,
  };
}

export function statusCommand(): Command {
  return new Command("status")
    .description("Show the cached login and check that BRF Manager still accepts it.")
    .option("--json", "print machine-readable JSON")
    .option("--offline", "don't call the API")
    .action(async (flags: { json?: boolean; offline?: boolean }) => {
      const { store, client } = createContext();
      const session = await store.get();
      if (!session) {
        if (flags.json) printJson({ loggedIn: false, sessionFile: store.sessionFile });
        else console.log(styleText("yellow", "Not logged in. Run 'brfmanager-cli login'."));
        process.exitCode = 1;
        return;
      }
      const status = describeSession(session);
      let connection: Record<string, unknown> | null = null;
      let valid: boolean | null = null;
      if (!flags.offline) {
        try {
          connection = await getConnectionStatus(client);
          valid = true;
        } catch (err) {
          if (!(err instanceof BrfManagerAuthError)) throw err;
          valid = false;
        }
      }
      if (flags.json) return printJson({ ...status, valid, connection, sessionFile: store.sessionFile });

      console.log(
        keyValues([
          ["Account", status.email ?? status.userId],
          ["User ID", status.userId],
          ["Cooperative", status.cooperativeId ?? "(not chosen; see 'brfmanager-cli use')"],
          ["Logged in", status.issuedAt ? formatUtc(new Date(status.issuedAt)) : null],
          ["Expires", status.expiresAt ? formatUtc(new Date(status.expiresAt)) : "unknown"],
          ["Refresh", status.hasRefreshToken ? "enabled" : "none (static token)"],
          [
            "Session",
            valid === null ? "not checked" : valid ? styleText("green", "valid") : styleText("red", "rejected by the API"),
          ],
        ]),
      );
      if (valid === false) {
        console.log(styleText("yellow", "Run 'brfmanager-cli login'."));
        process.exitCode = 1;
      }
    });
}

export function logoutCommand(): Command {
  return new Command("logout").description("Forget the cached login.").action(async () => {
    const { store } = createContext();
    console.log((await store.clear()) ? "Logged out." : "Not logged in.");
  });
}

export function useCommand(): Command {
  return new Command("use")
    .description("Choose the cooperative that commands read when no --cooperative is given.")
    .argument("[cooperativeId]", "cooperative ID (from 'brfmanager-cli cooperatives'); omit to clear the choice", parseId)
    .action(async (cooperativeId: string | undefined) => {
      const { store, client } = createContext();
      if (!(await store.get())) throw new BrfManagerAuthError("Not logged in. Run 'brfmanager-cli login'.");
      if (cooperativeId) {
        const coops = await searchCooperatives(client, { limit: 100 });
        const coop = coops.find((c) => c.id === cooperativeId);
        await store.setCooperative(cooperativeId);
        console.log(`Using ${styleText("cyan", coop?.name ?? cooperativeId)} (${cooperativeId}).`);
      } else {
        await store.setCooperative(null);
        console.log("Cleared the default cooperative.");
      }
    });
}
