import { Command } from "commander";
import { styleText } from "node:util";
import { createContext } from "../context.js";
import { parseId } from "./shared.js";

interface LoginFlags {
  token?: string;
  open?: boolean;
  cooperative?: string;
}

export function loginCommand(): Command {
  return new Command("login")
    .description("Log in to BRF Manager via browser OAuth (BankID, Google, or email link) and cache the session.")
    .option("--token <bearer>", "save an existing bearer token instead of opening a browser")
    .option("--no-open", "print the login URL without opening a browser automatically")
    .option("-c, --cooperative <id>", "default cooperative ID to save with the session", parseId)
    .action(async (flags: LoginFlags) => {
      const ctx = createContext();
      if (flags.token) {
        const session = await ctx.login.loginWithToken(flags.token, flags.cooperative);
        console.log(styleText("green", "Saved BRF Manager token."));
        if (session.email) console.log(`Account: ${session.email}`);
        console.log(`Session stored in ${ctx.store.sessionFile}`);
        return;
      }

      const session = await ctx.login.loginWithBrowser({
        openBrowser: flags.open,
        cooperativeId: flags.cooperative,
        onAuthUrl: (url) => {
          console.log("Open this URL in your browser to log in to BRF Manager:");
          console.log(styleText("cyan", url));
          console.log("Waiting for login callback...");
        },
      });
      console.log(styleText("green", "Logged in to BRF Manager."));
      if (session.email) console.log(`Account: ${session.email}`);
      console.log(`Session stored in ${ctx.store.sessionFile}`);
    });
}
