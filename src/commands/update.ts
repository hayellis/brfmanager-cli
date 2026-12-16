import { spawnSync } from "node:child_process";
import { Command } from "commander";
import { styleText } from "node:util";
import { defaultConfigDir } from "../config.js";
import { VERSION } from "../version.js";
import {
  RELEASES_URL,
  compareVersions,
  fetchLatestVersion,
  installKind,
  selfPath,
  updateCommandFor,
  writeCache,
} from "../update.js";

export function updateCommand(): Command {
  return new Command("update")
    .description("Check for a newer release and install it.")
    .option("--check", "only check, don't install")
    .action(async (flags: { check?: boolean }) => {
      const latest = await fetchLatestVersion();
      await writeCache(defaultConfigDir(), latest).catch(() => undefined);
      if (compareVersions(latest, VERSION) <= 0) {
        console.log(`brfmanager-cli ${VERSION} is up to date.`);
        return;
      }
      console.log(`brfmanager-cli ${styleText("cyan", latest)} is available (you have ${VERSION}).`);
      if (flags.check) return;

      const cmd = updateCommandFor(installKind(selfPath()), latest);
      if (!cmd) {
        console.log(`Automatic update is not supported for this install. Download from ${RELEASES_URL}`);
        return;
      }
      const [bin, args] = cmd;
      console.log(`Running: ${bin} ${args.join(" ")}`);
      const result = spawnSync(bin, args, { stdio: "inherit" });
      if (result.status !== 0) {
        throw new Error(`Update command exited with status ${result.status ?? 1}.`);
      }
    });
}
