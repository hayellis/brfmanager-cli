import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { nextVersion, setPackageVersion, setSourceVersion } from "../scripts/version.js";
import {
  compareVersions,
  installKind,
  isStale,
  updateChecksEnabled,
  updateCommandFor,
  updateNotice,
} from "../src/update.js";
import { VERSION } from "../src/version.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("version consistency and bump helpers", () => {
  it("keeps src/version.ts equal to package.json", () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { version: string };
    expect(VERSION).toBe(pkg.version);
  });

  it("computes next versions and rewrites version files", () => {
    expect(nextVersion("0.1.0", "patch")).toBe("0.1.1");
    expect(nextVersion("0.1.0", "minor")).toBe("0.2.0");
    expect(nextVersion("0.1.0", "major")).toBe("1.0.0");
    expect(nextVersion("0.1.0", "0.5.0")).toBe("0.5.0");
    expect(() => nextVersion("0.2.0", "0.1.9")).toThrow();
    expect(setPackageVersion('{\n  "version": "0.1.0"\n}', "0.2.0")).toContain('"version": "0.2.0"');
    expect(setSourceVersion('export const VERSION = "0.1.0";\n', "0.2.0")).toBe('export const VERSION = "0.2.0";\n');
  });
});

describe("update checker", () => {
  it("compares semver versions and detects install kinds", () => {
    expect(compareVersions("0.1.0", "0.2.0")).toBeLessThan(0);
    expect(compareVersions("1.0.0-rc.1", "1.0.0")).toBeLessThan(0);
    expect(compareVersions("0.2.0", "0.2.0")).toBe(0);

    expect(installKind("/home/u/.local/share/mise/installs/npm-hayellis-brfmanager-cli/0.1.0/dist/cli.js")).toBe("mise-npm");
    expect(installKind("/home/u/.local/share/mise/installs/github-hayellis-brfmanager-cli/0.1.0/brfmanager-cli.mjs")).toBe("mise-github");
    expect(installKind("/usr/lib/node_modules/@hayellis/brfmanager-cli/dist/cli.js")).toBe("npm");
    expect(installKind("/home/u/Projects/brfmanager-cli/src/update.ts")).toBe("other");

    expect(updateCommandFor("mise-github", "0.2.0")).toEqual(["mise", ["upgrade", "github:hayellis/brfmanager-cli"]]);
    expect(updateCommandFor("other", "0.2.0")).toBeNull();
  });

  it("respects TTY, CI, opt-out env, staleness, and notice formatting", () => {
    expect(updateChecksEnabled({}, false)).toBe(false);
    expect(updateChecksEnabled({ CI: "1" }, true)).toBe(false);
    expect(updateChecksEnabled({ BRFMANAGER_NO_UPDATE_CHECK: "1" }, true)).toBe(false);
    expect(updateChecksEnabled({}, true)).toBe(true);

    const now = new Date("2026-12-16T12:00:00Z");
    expect(isStale(null, now)).toBe(true);
    expect(isStale({ checkedAt: "2026-12-16T06:00:00Z", latest: "0.2.0" }, now)).toBe(false);
    expect(isStale({ checkedAt: "2026-12-14T06:00:00Z", latest: "0.2.0" }, now)).toBe(true);

    expect(updateNotice("0.1.0", { checkedAt: now.toISOString(), latest: "0.2.0" })).toContain("0.2.0 is available");
    expect(updateNotice("0.2.0", { checkedAt: now.toISOString(), latest: "0.2.0" })).toBeNull();
  });
});
