import { BrfManagerClient } from "./api/client.js";
import { LoginService } from "./auth/loginService.js";
import { SessionStore, userIdFromToken } from "./auth/sessionStore.js";
import { type BrfManagerOptions, loadOptions } from "./config.js";
import { HttpClient } from "./http.js";

/** Everything a command needs, wired from the environment. */
export interface BrfManagerContext {
  options: BrfManagerOptions;
  store: SessionStore;
  http: HttpClient;
  login: LoginService;
  client: BrfManagerClient;
}

export function createContext(options: BrfManagerOptions = loadOptions()): BrfManagerContext {
  const seed = options.token
    ? {
        accessToken: options.token,
        userId: userIdFromToken(options.token),
        cooperativeId: options.envCooperativeId ?? null,
      }
    : undefined;
  const store = new SessionStore(options.configDir, seed);
  const http = new HttpClient({ baseUrl: options.baseUrl, verbose: options.verbose });
  const login = new LoginService(options.authServerUrl, store, http.fetch);
  return { options, store, http, login, client: new BrfManagerClient(http, store, login) };
}
