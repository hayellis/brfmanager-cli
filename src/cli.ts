#!/usr/bin/env node
import { Command } from "commander";
import { styleText } from "node:util";
import { BrfManagerAuthError, BrfManagerLoginError } from "./auth/errors.js";
import { BrfManagerApiError } from "./api/client.js";
import { VERSION } from "./version.js";
import { loginCommand } from "./commands/login.js";
import { logoutCommand, statusCommand, useCommand } from "./commands/session.js";
import { mcpCommand } from "./commands/mcp.js";
import {
  cooperativeDetailCommand,
  cooperativesCommand,
  meCommand,
  yearOverviewCommand,
} from "./commands/cooperatives.js";
import { boardCommand, meetingCommand, meetingsCommand, uploadProtocolCommand } from "./commands/board.js";
import { documentsCommand, downloadCommand, updateDocumentCommand } from "./commands/documents.js";
import { taskCommand, tasksCommand } from "./commands/tasks.js";
import { actionsCommand, plansCommand } from "./commands/maintenance.js";
import {
  balanceSheetCommand,
  budgetsCommand,
  financialsCommand,
  incomeStatementCommand,
  loansCommand,
} from "./commands/economy.js";
import { areasCommand, buildingsCommand, componentsCommand, propertiesCommand } from "./commands/property.js";
import {
  agreementCommand,
  agreementsCommand,
  complianceCommand,
  incidentCommand,
  incidentsCommand,
  parkingCommand,
  projectCommand,
  projectsCommand,
  workOrdersCommand,
} from "./commands/operations.js";
import { updateCommand } from "./commands/update.js";
import { defaultConfigDir } from "./config.js";
import { stripControlChars } from "./sanitize.js";
import { WORKER_ENV, checkForUpdates, refreshCache } from "./update.js";

// Exit quietly when the reader goes away (e.g. `brfmanager-cli documents | head`).
for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EPIPE") process.exit(0);
    throw err;
  });
}

const program = new Command("brfmanager-cli")
  .description("Command-line client for the BRF Manager (brfmanager.se) platform.")
  .version(VERSION)
  .showHelpAfterError()
  .addCommand(loginCommand())
  .addCommand(logoutCommand())
  .addCommand(statusCommand())
  .addCommand(useCommand())
  .addCommand(mcpCommand())
  .addCommand(meCommand())
  .addCommand(cooperativesCommand())
  .addCommand(cooperativeDetailCommand())
  .addCommand(yearOverviewCommand())
  .addCommand(boardCommand())
  .addCommand(meetingsCommand())
  .addCommand(meetingCommand())
  .addCommand(uploadProtocolCommand())
  .addCommand(documentsCommand())
  .addCommand(downloadCommand())
  .addCommand(updateDocumentCommand())
  .addCommand(tasksCommand())
  .addCommand(taskCommand())
  .addCommand(plansCommand())
  .addCommand(actionsCommand())
  .addCommand(financialsCommand())
  .addCommand(loansCommand())
  .addCommand(budgetsCommand())
  .addCommand(incomeStatementCommand())
  .addCommand(balanceSheetCommand())
  .addCommand(propertiesCommand())
  .addCommand(buildingsCommand())
  .addCommand(areasCommand())
  .addCommand(componentsCommand())
  .addCommand(incidentsCommand())
  .addCommand(incidentCommand())
  .addCommand(workOrdersCommand())
  .addCommand(agreementsCommand())
  .addCommand(agreementCommand())
  .addCommand(projectsCommand())
  .addCommand(projectCommand())
  .addCommand(parkingCommand())
  .addCommand(complianceCommand())
  .addCommand(updateCommand());

const workerConfigDir = process.env[WORKER_ENV];
if (workerConfigDir) {
  await refreshCache(workerConfigDir).catch(() => undefined);
  process.exit(0);
}

if (process.argv[2] !== "update") {
  await checkForUpdates({ current: VERSION, configDir: defaultConfigDir() }).catch(() => undefined);
}

try {
  await program.parseAsync();
} catch (err) {
  if (err instanceof Error && err.name === "ExitPromptError") {
    process.exitCode = 130;
  } else if (err instanceof BrfManagerLoginError || err instanceof BrfManagerAuthError || err instanceof BrfManagerApiError) {
    console.error(styleText("red", err.message));
    process.exitCode = 1;
  } else if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
    console.error(styleText("red", "Request to BRF Manager timed out. Re-run with BRFMANAGER_VERBOSE=1 to see which call stalls."));
    process.exitCode = 1;
  } else {
    // May quote server data, e.g. a JSON.parse error.
    console.error(styleText("red", stripControlChars(err instanceof Error ? err.message : String(err))));
    process.exitCode = 1;
  }
}
