# QMS PAD

QMS PAD is a fair-launch token platform for **QMS Testnet 2** (chain ID 19480). Anyone can launch a token for a small fee, everyone trades it on a bonding curve, and when the curve has raised its target the token graduates to the QWAP DEX with its liquidity locked for good.

Every token has a fixed supply of 1,000,000,000: 800,000,000 are sold on the curve and 200,000,000 are held back for DEX liquidity. A trading fee that starts at 10% and falls to 1% over the first minute discourages sniping, and it is split 70% to the token creator and 30% to the platform, paid inside each trade.

> QMS PAD runs on a test network. Test QMS and every token launched here have no real value, and the contracts have not had an independent third-party audit.

## Features

- **Explore**: trending carousel (top tokens by 24h volume), tabs (Market cap, New, Active, Near graduation, Graduated), search, a "Has links" filter, list and grid views, sortable table with 24h volume, trades, price graph and graduation progress.
- **Create**: one page with token details, links and the launch terms, a live preview and an AI assistant that drafts the name, ticker and description. The logo, description and links are written to the launch transaction logs, so no server is needed.
- **Token page** (`/token/<address>`): candlestick chart (market cap or price, 1m to 1D), full trade and holder history, the creator details, a trust summary and the swap box.
- **Swap**: on the bonding curve while a token is live, and on the DEX pool after it graduates through Launchpad V2. The **Swap** page (`/qwap`) is one Sell / Receive box with a searchable token list: any QWAP asset or launchpad token to any other, one or two steps signed by your own wallet.
- **Profile**: editable display name, balance, portfolio value, curve profit and loss, holdings, created tokens, trade history and the fees you earned. A claim box appears only if a fee could not be delivered.
- **Docs** (`/docs`): the project documentation, including the public developer API, with a sidebar and an on-page contents list.
- **Developer API** (`/api/...`): read endpoints and unsigned-transaction preparation for scripts and AI agents.
- **Finality badge**: shows the latest finalized block of QMS's post-quantum finality layer.
- Light and dark themes.

## Contracts

| Contract | Role |
|---|---|
| `QMSLaunchpad` (V1) | Creates tokens and runs their curves. Deployed and immutable, bound to the first QWAP router. |
| `QMSLaunchpadV2` | Same curves and fees. Creates the DEX pair at graduation at the final curve price and sends the LP to a permanent vault. |
| `QMSLPVault` | Holds graduation LP tokens forever. It has no function that can move them out. |
| `QMSPairV2`, `QMSFactoryV2`, `QMSRouterV2` | The UniswapV2-compatible DEX (pools, pool creation, swaps). |
| `QMSProfiles` | Optional public registry of wallet display names. |

V1 tokens keep trading on their curve and cannot swap after graduation (their legacy pool has no swap function). New tokens are created on V2 once it is configured. See `/docs/launchpad-versions` for the full comparison.

## Tech stack

- React 18, Vite, TypeScript, Tailwind CSS
- wagmi, viem, ConnectKit, lightweight-charts
- Solidity 0.8.28 with Foundry. Dependencies are vendored in `lib/`
- Serverless API in `api/` (Vercel functions), served by Vite in development

## Getting started

Prerequisites: [Bun](https://bun.sh) and [Foundry](https://book.getfoundry.sh).

```bash
bun install
cp .env.example .env     # then fill it in (see below)
bun run dev              # http://localhost:5173, API at /api/...
```

If `forge build` cannot find a library, run `bun run contracts:setup`.

## Environment variables

Public values (used by the app and the API):

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_LAUNCHPAD_ADDRESS` | Launchpad V1 |
| `NEXT_PUBLIC_LAUNCHPAD_V2_ADDRESS` | Launchpad V2. New tokens are created here when set |
| `NEXT_PUBLIC_LP_VAULT_ADDRESS` | The V2 LP vault (shown in the interface) |
| `NEXT_PUBLIC_DEX_ROUTER_V2_ADDRESS`, `NEXT_PUBLIC_DEX_FACTORY_V2_ADDRESS` | The swap-capable DEX |
| `NEXT_PUBLIC_QWAP_ROUTER_ADDRESS`, `NEXT_PUBLIC_QMS_FACTORY_V2_ADDRESS` | The legacy router and factory V1 graduates into |
| `NEXT_PUBLIC_WQMS_ADDRESS` | Wrapped QMS (defaults to the Testnet 2 deployment) |
| `NEXT_PUBLIC_PROFILES_ADDRESS` | Optional name registry. Without it names stay in the browser |
| `NEXT_PUBLIC_DEX_DENYLIST` | Comma-separated token or pair addresses to hide in the app and API (application level only) |

Secrets (server side only, never commit them):

| Variable | Purpose |
|---|---|
| `DEEPSEEK_API_KEY`, `OPENROUTER_API_KEY` | Optional keys for the AI assistant. Without one a built-in suggestion is used |
| `PRIVATE_KEY` | Deployer key, used only by the deploy scripts |
| `PLATFORM_FEE_RECIPIENT` | Wallet that receives platform fees (Launchpad V2 deploy) |

Optional deploy overrides: `QWAP_ROUTER`, `FACTORY`, `WQMS_ADDRESS`, `LP_VAULT`, `FEE_TO_SETTER`, `ALLOW_ANY_CHAIN`.

## Scripts

| Command | What it does |
|---|---|
| `bun run dev` | Development server with the API |
| `bun run build`, `bun run preview` | Production build and preview |
| `bun run check` | Linter and type checker |
| `bun run contracts:build`, `forge test -j 1` | Compile and test the contracts (use `-j 1`: two deploy-script tests share environment variables) |
| `bun run test:e2e` | Local-chain end-to-end checks of the API rules: V1 tokens stay `409`, a hidden pool disappears, a V2 token graduates, locks its LP and swaps both ways |
| `bun run deploy:dex` | Deploy QMSFactoryV2 and QMSRouterV2 |
| `bun run deploy:launchpad-v2` | Deploy QMSLaunchpadV2 and its LP vault |
| `bun run deploy:profiles` | Deploy the name registry |
| `bun run deploy:qms` | Deploy Launchpad V1 (legacy) |

Deploy in this order: DEX, Launchpad V2, then the optional name registry. Put the printed addresses in `.env` and restart. Full steps, the verification commands and the owner operations are in `/docs/deploy-and-operate`.

## Public API

| Endpoint | Purpose |
|---|---|
| `GET /api/tokens` | Launches from every launchpad, with `launchpadVersion` |
| `GET /api/pairs` | DEX pairs and whether each can swap |
| `GET /api/finality` | Latest and finalized blocks |
| `POST /api/agent/prepare-tx` | Unsigned `createToken`, `buy` and `sell` transactions |
| `POST /api/ai/generate-token` | AI token idea (same origin, rate limited) |

Examples and the response formats are in `/docs/developer-api`. The API never signs or sends a transaction.

## Deploying the app

The app builds to static files and every file in `api/` becomes a serverless function on Vercel. Set the same environment variables in the project settings. `vercel.json` keeps page routes working.

## Project layout

```
contracts/   Solidity sources, tests (test/), deploy scripts (script/)
api/         Serverless endpoints and shared code (_lib/)
src/         The app: pages, components, hooks, docs content (docs/)
scripts/     Setup, end-to-end checks and deploy helpers
lib/         Vendored Solidity dependencies
```

## Security

Fees are paid inside each trade, the supply is fixed, and the owner can neither pause trading nor touch curve funds or LP tokens. Display names and token details are written by their creators and are not verified. A hidden pool is hidden only in this app and API: anyone can still call the contracts directly. Read `/docs/security` before relying on anything here.
