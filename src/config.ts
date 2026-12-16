import os from "node:os";
import path from "node:path";

export interface BrfManagerOptions {
  /** Base URL of BRF Manager (default: https://www.brfmanager.se). */
  baseUrl: string;
  /** OAuth 2.1 authorization server URL (default: Supabase Auth advertised by /.well-known/oauth-protected-resource). */
  authServerUrl: string;
  /** $BRFMANAGER_COOPERATIVE_ID (undefined when unset), preferred over the cooperative chosen with `use`. */
  envCooperativeId?: string;
  /** Seed bearer token ($BRFMANAGER_TOKEN), used when no session.json is cached. */
  token?: string;
  /** Directory holding session.json. */
  configDir: string;
  verbose: boolean;
}

export const DEFAULT_BASE_URL = "https://www.brfmanager.se";
export const DEFAULT_AUTH_SERVER_URL = "https://graddirfblcqhmcvmrhv.supabase.co/auth/v1";

export function defaultConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  return path.join(base, "brfmanager");
}

export function loadOptions(env: NodeJS.ProcessEnv = process.env): BrfManagerOptions {
  return {
    baseUrl: (env.BRFMANAGER_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, ""),
    authServerUrl: (env.BRFMANAGER_AUTH_URL || DEFAULT_AUTH_SERVER_URL).replace(/\/+$/, ""),
    envCooperativeId: env.BRFMANAGER_COOPERATIVE_ID || undefined,
    token: env.BRFMANAGER_TOKEN || undefined,
    configDir: defaultConfigDir(env),
    verbose: env.BRFMANAGER_VERBOSE === "1",
  };
}
