# BRF Manager Backend & API Notes

Reverse-engineered on 2026-12-16 using [REA](https://github.com/morluto/rea) (`rea-agents@7.1.0`) against:

1. **BRF Manager Desktop (`@bjorch/desktop` v0.1.13)** `app.asar` (SHA-256 `ae497aa2dc0b4abf16bbf9504677c46fed92f6fb69df6b108c15c8f6098f837a`, REA `analyze_javascript_application` evidence `ev_a68f9bfda96d26e7cd26ca850a35df6bd37deb7e0ba5a29391c7fabd20a985bc`).
2. **BRF Manager Web App (`https://www.brfmanager.se/auth`)** live Next.js chunks (REA `inspect_web_page` evidence `ev_057b85b7b45ebc1428e82f5303cb3244ae344628b6379b1f86d859bdb5ada87b` + `export_web_scripts` evidence `ev_d5b1f825c9fce9454c1d2c84a8f09a91a8d7639c02eb803170dcbac4b362563a`).
3. **OAuth Protected Resource & Authorization Server discovery** at `https://www.brfmanager.se/.well-known/oauth-protected-resource` and `https://graddirfblcqhmcvmrhv.supabase.co/auth/v1/.well-known/oauth-authorization-server`.

## Architecture Overview

BRF Manager (`https://www.brfmanager.se`, formerly `bjorch.com`) is a Next.js App Router application deployed on Vercel, backed by Supabase (`https://graddirfblcqhmcvmrhv.supabase.co`).

It exposes three API surfaces:

### 1. First-Party MCP API (`/api/mcp`) — Used by `brfmanager-cli`

- **Endpoint**: `POST https://www.brfmanager.se/api/mcp` (Streamable HTTP MCP, JSON-RPC 2.0)
- **Discovery**: `GET https://www.brfmanager.se/.well-known/oauth-protected-resource` returns:
  ```json
  {
    "resource": "https://www.brfmanager.se/api/mcp",
    "authorization_servers": ["https://graddirfblcqhmcvmrhv.supabase.co/auth/v1"],
    "scopes_supported": ["openid", "profile", "email", "offline_access"],
    "bearer_methods_supported": ["header"],
    "resource_name": "BRF Manager"
  }
  ```
- **Auth**: OAuth 2.1 Authorization Code + PKCE (`S256`) with Dynamic Client Registration at `https://graddirfblcqhmcvmrhv.supabase.co/auth/v1/oauth/clients/register` (`token_endpoint_auth_method: "none"`).
  - Supports `refresh_token` (`offline_access` scope) so the CLI automatically refreshes expired access tokens.
  - During browser login, the user can sign in with BankID, Google, or email magic link on `www.brfmanager.se/auth`.
- **Protocol**: JSON-RPC 2.0 (`initialize`, `tools/list`, `tools/call`) with `Authorization: Bearer <access_token>` and `Accept: application/json, text/event-stream`. Responses may be either JSON or Server-Sent Events (`text/event-stream`), and the server may return `Mcp-Session-Id`.
- **Coverage**: 200+ typed tools covering cooperatives, board meetings, documents, tasks, maintenance plans & actions, financials, loans, budgets, properties/buildings/areas/components, incidents, work orders, agreements, projects, parking, compliance, and K3 asset registers.

- **Response shapes**: every tool publishes an `inputSchema` and an `outputSchema` in `tools/list`; print them with `brfmanager-cli mcp --list --raw`. `src/api/models.ts` follows them (checked 2026-12-30). Things that are easy to get wrong:
  - List tools wrap their array under a named key (`boardMembers`, `workOrders`, `requirements`, ...).
  - Detail tools wrap their object (`{ task }`, `{ incident }`, `{ agreement }`, `{ meeting }`, `{ document }`, `{ user }`), except `get_project_details`, which is flat.
  - `list_incidents` and `list_work_orders` take `status` (and `priority`) as arrays; other tools take a string.
  - `financialYearId` is an integer, from `list_financial_years`; most other IDs are UUIDs.
  - `list_tasks` returns only your own tasks unless `view` is set.
  - `limit` has a maximum per tool (50 for `search_cooperatives`); a larger value is an error.

### 2. Web App tRPC API (`/api/trpc`)

- Used by the Next.js frontend with `credentials: "include"` and SuperJSON transformer.
- Authenticated via the Supabase SSR cookie named `bjorch-auth-token` (observed in module `93545`).
- BankID login uses `auth.bankidInitiate`, `auth.bankidPollSession`, and for Hugo-backed BankID sessions (`sessionId.startsWith("hugo:")`) an NDJSON stream at `POST /api/auth/bankid/hugo/collect`.

### 3. Desktop Sync REST API (`/api/desktop/*`)

Observed in `@bjorch/desktop` (`src/main.cjs`):

- `GET /api/desktop/cooperatives`
- `POST /api/desktop/cooperatives/star`
- `GET /api/desktop/files`
- `GET /api/desktop/files/revision`
- `GET /api/desktop/files/:id/download`
- `POST /api/desktop/files/:id/archive`
- `POST /api/desktop/folders`
- `POST /api/desktop/folders/:id/archive`
- `PATCH /api/desktop/visibility`
- `GET /api/desktop/realtime`
- `POST /api/cooperative/files/upload` (multipart form upload)

Authenticated via Electron session cookies (`credentials: "include"`) after logging in at `https://www.brfmanager.se/auth`, with header `X-Bjorch-Desktop-Version`.
