import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readIfExists, writePrivate } from "./fs.js";

/** The npm package (npmjs.org) and the GitHub repo whose releases carry the bundled CLI. */
export const PACKAGE_NAME = "@hayellis/brfmanager-cli";
export const GITHUB_REPO = "hayellis/brfmanager-cli";
export const RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases`;
export const LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const WORKER_ENV = "BRFMANAGER_UPDATE_CHECK_WORKER";
const STRICT_SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export type FetchFn = typeof fetch;

export interface UpdateCache {
  checkedAt: string;
  latest: string | null;
}

export const cacheFile = (configDir: string) => path.join(configDir, "update-check.json");
export const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";

export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core = "", pre] = v.split("-", 2);
    return { nums: core.split(".").map((n) => Number.parseInt(n, 10) || 0), pre };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    const d = (pa.nums[i] ?? 0) - (pb.nums[i] ?? 0);
    if (d !== 0) return d;
  }
  if (pa.pre === pb.pre) return 0;
  if (pa.pre === undefined) return 1;
  if (pb.pre === undefined) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

export async function fetchLatestVersion(fetchFn: FetchFn = fetch, timeoutMs = 10_000): Promise<string> {
  const res = await fetchFn(LATEST_RELEASE_API, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "brfmanager-cli" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`GitHub returned HTTP ${res.status} for the latest release`);
  const body = (await res.json()) as { tag_name?: unknown };
  const version = typeof body.tag_name === "string" ? body.tag_name.replace(/^v/, "") : "";
  if (!STRICT_SEMVER.test(version)) {
    throw new Error(`Unexpected release tag: ${String(body.tag_name).slice(0, 100)}`);
  }
  return version;
}

export async function readCache(configDir: string): Promise<UpdateCache | null> {
  try {
    const raw = await readIfExists(cacheFile(configDir));
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<UpdateCache>;
    if (typeof data.checkedAt !== "string") return null;
    const latest = typeof data.latest === "string" && STRICT_SEMVER.test(data.latest) ? data.latest : null;
    return { checkedAt: data.checkedAt, latest };
  } catch {
    return null;
  }
}

export async function writeCache(configDir: string, latest: string | null, now = new Date()): Promise<void> {
  await writePrivate(cacheFile(configDir), JSON.stringify({ checkedAt: now.toISOString(), latest }, null, 2) + "\n");
}

export async function refreshCache(configDir: string, fetchFn: FetchFn = fetch, now = new Date()): Promise<string | null> {
  let latest: string | null = null;
  try {
    latest = await fetchLatestVersion(fetchFn);
  } catch {
    // Offline or rate-limited: try again after the interval.
  }
  await writeCache(configDir, latest, now);
  return latest;
}

export function isStale(cache: UpdateCache | null, now = new Date()): boolean {
  if (!cache) return true;
  const checked = Date.parse(cache.checkedAt);
  return !Number.isFinite(checked) || now.getTime() - checked >= CHECK_INTERVAL_MS || checked > now.getTime();
}

export function updateNotice(current: string, cache: UpdateCache | null): string | null {
  if (!cache?.latest || compareVersions(cache.latest, current) <= 0) return null;
  return `brfmanager-cli ${cache.latest} is available (you have ${current}). Run 'brfmanager-cli update' to install it.`;
}

export function updateChecksEnabled(env: NodeJS.ProcessEnv, isTTY: boolean): boolean {
  if (!isTTY) return false;
  if (env.CI) return false;
  return !["1", "true"].includes((env.BRFMANAGER_NO_UPDATE_CHECK ?? "").toLowerCase());
}

export type InstallKind = "mise-npm" | "mise-github" | "npm" | "other";
export const MISE_NPM_TOOL = `npm:${PACKAGE_NAME}`;
export const MISE_GITHUB_TOOL = `github:${GITHUB_REPO}`;

export function installKind(modulePath: string): InstallKind {
  const p = modulePath.split(path.sep).join("/");
  if (p.includes("/installs/npm-hayellis-brfmanager-cli/")) return "mise-npm";
  if (p.includes("/installs/github-hayellis-brfmanager-cli/")) return "mise-github";
  if (p.includes(`/node_modules/${PACKAGE_NAME}/`)) return "npm";
  return "other";
}

export function updateCommandFor(kind: InstallKind, version: string): [string, string[]] | null {
  switch (kind) {
    case "mise-npm":
      return ["mise", ["upgrade", MISE_NPM_TOOL]];
    case "mise-github":
      return ["mise", ["upgrade", MISE_GITHUB_TOOL]];
    case "npm":
      return [npmBin, ["install", "--global", `${PACKAGE_NAME}@${version}`]];
    case "other":
      return null;
  }
}

export const selfPath = () => fileURLToPath(import.meta.url);

export function spawnBackgroundCheck(configDir: string, entry = process.argv[1]): void {
  if (!entry || entry.endsWith(".ts")) return;
  try {
    spawn(process.execPath, [entry], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: { ...process.env, [WORKER_ENV]: configDir },
    }).unref();
  } catch {
    // Never let the update check break a command.
  }
}

export async function checkForUpdates(opts: {
  current: string;
  configDir: string;
  env?: NodeJS.ProcessEnv;
  isTTY?: boolean;
  now?: Date;
  print?: (line: string) => void;
  startCheck?: (configDir: string) => void;
}): Promise<void> {
  const env = opts.env ?? process.env;
  if (!updateChecksEnabled(env, opts.isTTY ?? Boolean(process.stderr.isTTY))) return;
  const cache = await readCache(opts.configDir);
  const notice = updateNotice(opts.current, cache);
  if (notice) (opts.print ?? ((l) => console.error(l)))(notice);
  if (isStale(cache, opts.now)) (opts.startCheck ?? spawnBackgroundCheck)(opts.configDir);
}
