# brfmanager-cli

Command-line client for [BRF Manager](https://www.brfmanager.se), the Swedish housing cooperative (bostadsrättsförening) management platform.

Built in the same style as [boappa-cli](https://github.com/hayellis/boappa-cli) and [phm-cli](https://github.com/hayellis/phm-cli).

## Install

brfmanager-cli needs Node 24 or newer. Releases are published to [npmjs.org](https://www.npmjs.com/package/@hayellis/brfmanager-cli) as `@hayellis/brfmanager-cli`, and attached to each [GitHub Release](https://github.com/hayellis/brfmanager-cli/releases) as a single file, `brfmanager-cli.mjs`. Neither needs an account or token.

**With mise (recommended).** Add brfmanager-cli to your global mise config (`~/.config/mise/config.toml`), then run `mise install`:

```toml
[tools]
node = "24"  # brfmanager-cli runs on node; mise doesn't add it for you
"npm:@hayellis/brfmanager-cli" = { version = "latest", minimum_release_age = "0s", allow_low_downloads = true }
```

To skip npm and use the single-file release instead, replace the second line with:

```toml
"github:hayellis/brfmanager-cli" = { version = "latest", asset_pattern = "brfmanager-cli.mjs", bin = "brfmanager-cli", minimum_release_age = "0s" }
```

**With npm:**

```bash
npm install -g @hayellis/brfmanager-cli
```

**Updating.** `brfmanager-cli update` uses whatever installed it: `mise upgrade` for a mise tool, `npm install -g` for npm.

## Authentication

Log in via OAuth 2.1 + PKCE in your browser (supports BankID, Google, and email link):

```bash
brfmanager-cli login
```

Your OAuth access & refresh tokens are stored with `0600` permissions in `~/.config/brfmanager/session.json` and refreshed automatically.

You can also pass an existing bearer token via `--token` or `$BRFMANAGER_TOKEN`, or run `brfmanager-cli login --no-open` on a headless machine to copy the URL manually.

## Quick Start

```bash
# Check login status
brfmanager-cli status

# List cooperatives and pick a default
brfmanager-cli cooperatives
brfmanager-cli use <cooperative-id>

# Read cooperative data (add --json on any command for machine-readable output)
brfmanager-cli cooperative
brfmanager-cli board
brfmanager-cli meetings
brfmanager-cli documents -q stadgar
brfmanager-cli download <document-id>
brfmanager-cli tasks
brfmanager-cli plans
brfmanager-cli actions <plan-id>
brfmanager-cli financials
brfmanager-cli loans
brfmanager-cli budgets
brfmanager-cli properties
brfmanager-cli buildings
brfmanager-cli areas
brfmanager-cli components
brfmanager-cli incidents
brfmanager-cli work-orders
brfmanager-cli agreements
brfmanager-cli projects
brfmanager-cli parking
brfmanager-cli compliance

# --json prints the server's whole response, including totals and paging
brfmanager-cli incidents --json | jq '.totalCount, .incidents[].title'

# Call any of BRF Manager's 200+ MCP tools directly
brfmanager-cli mcp --list
brfmanager-cli mcp get_active_k3_register -f cooperativeId={cooperative}
```

## Environment Variables

| Variable | Description |
|---|---|
| `BRFMANAGER_COOPERATIVE_ID` | Default cooperative ID (overrides `use`, overridden by `-c/--cooperative`) |
| `BRFMANAGER_TOKEN` | Static bearer token used when no `session.json` is cached. Never saved to disk, so pick a cooperative with `BRFMANAGER_COOPERATIVE_ID` rather than `use` |
| `BRFMANAGER_BASE_URL` | Override API base URL (default: `https://www.brfmanager.se`) |
| `BRFMANAGER_AUTH_URL` | Override OAuth server URL |
| `BRFMANAGER_VERBOSE` | Set to `1` to log HTTP requests and timings to stderr |
| `BRFMANAGER_NO_UPDATE_CHECK` | Set to `1` to disable daily update notices |

## Development

```bash
mise run install
mise run typecheck
mise run test
mise run build
mise run bundle
```

CI (`.github/workflows/ci.yml`) runs typecheck, test, build and bundle on every push to `master` and on pull requests.

## Releasing

Merge changes through pull requests: the release notes are generated from the PRs merged since the last tag. Then, on an up-to-date `master`:

```bash
mise run bump -- minor --dry-run   # preview: 0.1.0 → 0.2.0
mise run bump -- minor --push      # or patch, major, or an explicit 0.2.0
```

`bump` refuses to run unless the tree is clean, you're on `master`, `master` matches `origin/master`, and the tag doesn't exist yet. It runs typecheck and tests, then sets the version in `package.json` and `src/version.ts`, commits `Release vX.Y.Z` and creates an annotated tag. If any of that fails, it puts everything back. With `--push` it pushes `master` and the tag together, which starts the release. Without it, it prints the push command.

The release workflow checks that the tag matches `package.json` and runs the checks. It then publishes `@hayellis/brfmanager-cli` to npmjs.org with provenance, skipping a version that is already there. Finally it attaches `hayellis-brfmanager-cli-<version>.tgz`, the bundled `brfmanager-cli.mjs` and `SHA256SUMS` to a GitHub Release. npm comes first because the update check reads the latest GitHub Release, so a release is announced only after its npm package exists. To re-run the workflow for an existing tag, use *Run workflow* on the Release action with that tag.

**npm publishing.** The first publish uses an npm token: a granular token with publish rights, saved as the repo secret `NPM_TOKEN`. Once the package exists, add a trusted publisher on its npmjs.org settings page (GitHub Actions, repo `hayellis/brfmanager-cli`, workflow `release.yml`, allowed to `npm publish`) and delete the secret. Without `NPM_TOKEN`, the workflow authenticates through trusted publishing (OIDC).

## License

[MIT](LICENSE)
