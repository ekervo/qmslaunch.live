# QMS PAD

> QMS PAD - token launchpad on QMS Testnet 2

This is the **project memory** - what is worth remembering about this app. It helps future agents (or humans) understand and extend the project.

---

## What This App Does

QMS PAD: token launchpad for QMS Testnet 2 (chain 19480, native QMS, RPC https://rpc.testnet.qms.finance, explorer https://testnet.qmsscan.io). `contracts/QMSLaunchpad.sol` creates 1B-supply tokens (owner-updatable `creationFee`, default 0.1 QMS), sells 800M on a constant-product bonding curve whose size comes from `graduationTarget` (default 1000 QMS, snapshotted per token as `graduationTargetAtCreate`, `initVirtualQms = target/3`), charges a 10% to 1% anti-sniper fee over 60s (70% creator / 30% platform), and at the target graduates 200M tokens + the collected QMS into `qwapRouter` (UniswapV2-style) with LP burned to 0xdEaD. Owner calls `setLaunchParams(target, fee)`; failed platform/creator fee pushes accrue and are claimed via `claimPlatformFees` / `claimCreatorFees`.

## Decisions and status

- The app is Vite + React (the sandbox stack), not Next.js. `vite.config.ts` sets `envPrefix: ['VITE_', 'NEXT_PUBLIC_']` so `NEXT_PUBLIC_LAUNCHPAD_ADDRESS` and `NEXT_PUBLIC_QWAP_ROUTER_ADDRESS` work.
- Contract is reviewed and has Foundry tests in `contracts/test/QMSLaunchpad.*.t.sol` (mock QWAP). It is NOT deployed: QMS Testnet 2 is not a Circle-supported deploy target. Deploy with `bun run deploy:qms` (forge script, `--legacy`, needs PRIVATE_KEY, PLATFORM_FEE_RECIPIENT, QWAP_ROUTER_ADDRESS).
- The router is the user's own QWAP router address, passed to the constructor (`QWAP_ROUTER_ADDRESS`). Contract file stays in `contracts/` (Foundry `src = "contracts"`), not `src/` which is the frontend.
- Pair is precreated per token and locked against transfers until graduation; a one-sided WETH donation to the pair is handled by minting liquidity directly. Failed creator fee payouts accrue in `pendingCreatorFees` (claim button in the header).
- Transactions: explicit EIP-1559 fees, 30% gas headroom, confirmation by polling the `latest` block (`src/hooks/useTx.ts`). Never wait on `safe`/`finalized`.
- ABI lives in `src/lib/launchpadAbi.ts` (generated with `forge inspect QMSLaunchpad abi --json`); regenerate after contract changes.
- Routing is a tiny history-API router in `src/lib/router.tsx` (`/` explore, `/about`); open token and search live in the URL (`?token=`, `?q=`). Theme lives in `src/lib/preferences.tsx`; the app is English only (copy for nav and About is in `src/i18n/en.ts`). Header and About design follow vorda.io (tab marker, reveal-on-scroll). Colors and type follow madang.fun: cream `day` theme (default) and navy `night` theme, one yellow accent (#f0dd48), Black Han Sans for headings (`.display`), IBM Plex Sans body, IBM Plex Mono for code; all tokens are CSS variables in `src/index.css`.
- Pages: `/` explore, `/about`, `/create`, `/token/<address>` (chart via lightweight-charts, history from event logs scanned from `createdBlock`/`graduatedBlock`, DEX swaps from the pair's Swap logs). Creator description/links/logo go through `createTokenWithMetadata` as JSON in the `TokenMetadata` event (max 16 KiB, logo resized to 128 px); the UI re-validates everything it reads back (`src/lib/metadata.ts`).
- `/docs` renders the project documentation from `src/docs/*.ts` (data blocks with {target}/{fee}/{launchpad}/{router} placeholders filled from the live contract). `/qwap[/<token>]` is the swap hub for tokens launched here. The header has no links to QMS docs or the external QWAP site; edit docs content in `src/docs/` when behavior changes.
- The animated quantum-signature background (`src/components/QuantumBackground.tsx`) replaced the old 3D sun. The About page has a post-quantum finality section and the docs have a matching page.
- Solidity deps are vendored in `lib/` (`lib/openzeppelin-contracts` v5.6.1 contracts only, `lib/forge-std`) and `remappings.txt` points there, so a downloaded copy compiles without `node_modules`. `scripts/setup-contracts.sh` repairs an empty `lib/`.
- Deployed address: not yet deployed.

## Tech Stack

- Frontend: React 18, Vite, TypeScript, Tailwind CSS
- Web3: wagmi v2, viem v2, ConnectKit
- Contracts: Solidity 0.8.28 + Foundry. Sources in `contracts/`, unit tests in `contracts/test/*.t.sol`. Build with `bun run contracts:build` (`forge build`), test with `bun run contracts:test` (`forge test`).
- Wallet: injected (MetaMask, etc.)
- Chain: QMS Testnet 2 (Chain ID: 19480), defined in `src/lib/chain.ts`
- Native token: QMS (18 decimals); no USDC used
- Toasts: Sonner

## Key Files

- `src/App.tsx` - Main application logic
- `src/components/` - UI components
- `src/config.ts` - wagmi config (chains, connectors, transports)


## To Run

```bash
bun install
bun run dev
```

- Brand: QMS PAD (card-stack mark + gradient wordmark in `src/components/BrandLogo.tsx`, favicon `public/qms-pad-mark.svg`). The Dashboard is now the Profile page at `/profile` (`/dashboard` still works). The profile name lives in localStorage only.
- Profile names: `contracts/QMSProfiles.sol` (optional registry, `NEXT_PUBLIC_PROFILES_ADDRESS`). Without it the name lives in localStorage only. `CreatorName` shows the name or the short address.
- API: Vercel-style functions in `api/` (shared code in `api/_lib`, imports use `.js` extensions). `vite.config.ts` serves them in dev and preview. Contracts are never touched by the API. Note: QMSRouterV2 only exposes `addLiquidityETH`, so the API cannot build DEX swaps; graduated tokens return `409 token_graduated`.
- DEX: `contracts/QMSPairV2.sol`, `QMSFactoryV2.sol`, `QMSRouterV2.sol` (UniswapV2-compatible, tests in `contracts/test/DexV2*.t.sol`), deploy with `bun run deploy:dex`. Env: `NEXT_PUBLIC_DEX_ROUTER_V2_ADDRESS`, `NEXT_PUBLIC_DEX_FACTORY_V2_ADDRESS`. The launchpad's router is immutable, so graduations from the current launchpad land in the legacy pool (no swap). `api/_lib/dex.ts` and `src/hooks/useDexPool.ts` find the V2 pool; `prepare-tx` returns real router calldata (`route: "dex"`) when a funded V2 pool exists, else `409 token_graduated`.
