# AGENTS.md — brfmanager-cli

TypeScript CLI (`brfmanager-cli`) for the BRF Manager platform (`https://www.brfmanager.se`), built in the same style as `../boappa-cli` and `../phm-cli`. Talks to BRF Manager's first-party Streamable HTTP MCP endpoint (`/api/mcp`) authenticated with Supabase OAuth 2.1 + PKCE (`https://graddirfblcqhmcvmrhv.supabase.co/auth/v1`). See `docs/api.md` for how the backend was reverse-engineered with REA.

## Stack

- Node 24 + pnpm 10, pinned in `mise.toml`; `node_modules/.bin` is on mise's PATH. Run tasks via `mise run <task>` (`install`, `build`, `bundle`, `dev`, `typecheck`, `test`, `bump`).
- Releases go to npmjs.org (`@hayellis/brfmanager-cli`, provenance) and GitHub Releases (`brfmanager-cli.mjs`, single-file esbuild bundle from `scripts/bundle.ts`).
- TypeScript 7 (`tsc`), ESM (`"type": "module"`, NodeNext — relative imports use `.js` extensions).
- `commander` for CLI commands/options, `node:util` `styleText` for colour.
- `vitest` for tests, `tsx` for running from source.

## Layout

| Path | Purpose |
|---|---|
| `src/cli.ts` | Entry point; registers commands, maps errors to exit codes, runs background update check |
| `src/config.ts` | `loadOptions()` from env (`BRFMANAGER_*`); API base `https://www.brfmanager.se`, auth server `https://graddirfblcqhmcvmrhv.supabase.co/auth/v1` |
| `src/http.ts` | `HttpClient` fetch wrapper: base URL, bearer token, timeouts, verbose log, refuses other origins |
| `src/auth/` | `LoginService` (OAuth 2.1 + PKCE with Dynamic Client Registration + loopback callback + `refresh_token` + static `--token`), `SessionStore` (`~/.config/brfmanager/session.json`, mode `0600`), `BrfManagerAuthError` / `BrfManagerLoginError` |
| `src/api/client.ts` | `BrfManagerClient`: Streamable HTTP MCP JSON-RPC 2.0 client (`/api/mcp`), handles JSON and SSE (`text/event-stream`), propagates `Mcp-Session-Id`, refreshes expiring/401 tokens automatically, strips terminal control chars |
| `src/api/brfmanager.ts`, `src/api/models.ts` | Typed read-only MCP tool wrappers and domain interfaces |
| `src/context.ts` | `createContext()` wires options → store → http → login → client |
| `src/commands/` | One file per area: `login`, `session` (`status`, `logout`, `use`), `mcp` (escape hatch to list/call any MCP tool), `cooperatives` (`me`, `cooperatives`, `cooperative`, `year-overview`), `board` (`board`, `meetings`, `meeting`), `documents` (`documents`, `download`), `tasks` (`tasks`, `task`), `maintenance` (`plans`, `actions`), `economy` (`financials`, `loans`, `budgets`, `income-statement`, `balance-sheet`), `property` (`properties`, `buildings`, `areas`, `components`), `operations` (`incidents`, `incident`, `work-orders`, `agreements`, `agreement`, `projects`, `project`, `parking`, `compliance`), `update`. `shared.ts` has `cooperativeCommand()`/`cooperativeContext()`, `resolveCooperativeId()`, `printList()` (table or `--json` for every list command), formatting helpers |
| `src/redact.ts` | `redactSensitive` (blanks tokens & personal numbers at any depth); `printJson` uses it |
| `src/sanitize.ts` | `stripControlChars`: removes terminal escape bytes from server data and error messages |
| `src/output.ts`, `src/fs.ts` | `renderTable`/`formatUtc`; `writePrivate` (0600 files, 0700 dirs) and `readIfExists` |
| `src/update.ts`, `src/commands/update.ts` | Daily GitHub Releases update check + self-updater (`mise-npm`, `mise-github`, `npm`) |
| `scripts/` | `bundle.ts` (esbuild single file `out/brfmanager-cli.mjs`), `bump.ts` & `version.ts` |
| `test/` | Hermetic vitest tests with injected mock `fetch` (`test/helpers.ts`) |

## Conventions

- Inject `fetch` and temp config dirs in tests; **never hit the real API from tests**.
- Session file: `~/.config/brfmanager/session.json`, chmod `0600`.
- Cooperative resolution (`resolveCooperativeId`): `--cooperative`, `$BRFMANAGER_COOPERATIVE_ID`, the one saved with `use`, else the user's only cooperative.
- Built-in commands are read-only; keep them read-only unless explicitly asked to add mutations. `mcp <tool>` is the raw escape hatch.
- Never send the BRF Manager bearer token to pre-signed document download URLs or any other origin.
- Keep `src/version.ts` equal to `package.json` (enforced by `test/update.test.ts`).
- Never commit credentials, `session.json`, or `.har` captures.
