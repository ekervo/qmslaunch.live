# QMS PAD

Project memory: what is worth knowing before changing this app.

## What it is

A fair-launch token platform on QMS Testnet 2 (chain 19480, native QMS, RPC https://rpc.testnet.qms.finance, explorer https://testnet.qmsscan.io). Tokens have a fixed 1B supply: 800M on a constant-product curve, 200M for DEX liquidity. Fee 10% falling 0.15%/s to 1% over 60s, split 70% creator / 30% platform and PAID INSIDE EACH TRADE (undelivered shares are held and claimed; they stay at 0 for ordinary wallets). Graduation at the per-token target (default 1000 QMS, `initVirtualQms = target / 3`).

## Contracts (`contracts/`, Foundry `src = "contracts"`)

- `QMSLaunchpad.sol` (V1): deployed, immutable, bound to the legacy router (only `addLiquidityETH`). Pair is created with the token and transfer-locked; LP goes to 0xdEaD. Graduated V1 tokens have NO swap function: the API answers `409 token_graduated` and the UI shows "Graduated DEX Swap pending Router V2 upgrade". V1 tokens are never routed to the new DEX.
- `QMSLaunchpadV2.sol` + `QMSLPVault.sol`: bound to the new factory/router/WQMS. The pair is only predicted (CREATE2) and transfer-locked until graduation, then created and funded at the final curve price; LP goes to the vault (no way out). Donation to the pair is neutralised (`DonationSkimmed`/`DonationNeutralized`); a donation of at least the whole raise can only raise the opening price. `GRADUATION_MIN_GAS` is 3,000,000 (V1: 1,500,000). Ownable2Step.
- `QMSPairV2.sol`, `QMSFactoryV2.sol`, `QMSRouterV2.sol`, `QMSDexLibrary.sol`, `IQMSDex.sol`: UniswapV2-compatible DEX with revert strings. `QMSProfiles.sol`: optional name registry.
- Tests: `forge test -j 1` (two deploy-script tests share process env). `bun run test:e2e` (`scripts/e2e-dex-gating.ts`) spins a local chain and checks the API rules.
- Solidity deps are vendored in `lib/` (OpenZeppelin 5.6.1 contracts, forge-std); `remappings.txt` points there. `scripts/setup-contracts.sh` repairs an empty `lib/`.
- Deploy scripts need `--legacy` on QMS: `bun run deploy:dex`, `deploy:launchpad-v2` (needs `PLATFORM_FEE_RECIPIENT`), `deploy:profiles`, `deploy:qms` (V1).
- The writer tooling refuses to create a second contract beside an existing one: `QMSLaunchpadV2.sol` was derived from V1 by a script, then reviewed and tested.

## App (Vite + React, not Next.js)

- `vite.config.ts` sets `envPrefix: ['VITE_', 'NEXT_PUBLIC_']`, so `NEXT_PUBLIC_*` variables work. It also serves `api/` in dev and preview.
- Routing is a small history router (`src/lib/router.tsx`): `/`, `/about`, `/create`, `/token/<address>`, `/qwap[/<token>]`, `/profile` (`/dashboard` alias), `/docs[/<slug>]`.
- Config and addresses: `src/lib/chain.ts` (`LAUNCHPADS`, `PRIMARY_LAUNCHPAD`, V2, vault, DEX, profiles). `TokenInfo` carries `launchpad` and `version`; always use `info.launchpad` for per-token calls, never a global address.
- Transactions: `src/hooks/useTx.ts` (explicit EIP-1559 fees, 30% gas headroom, confirmation by polling the `latest` block, never `safe`/`finalized`).
- Event logs are read in 100-block ranges (the RPC limit): always go through `scanRanges` in `src/lib/logs.ts`.
- DEX swaps in the UI: `src/hooks/useDexPool.ts` returns a pool only for tokens graduated through V2 whose pair matches and is not denylisted. `src/lib/denylist.ts` + `src/lib/dexDenylistDefaults.ts` hide pools (QMSDOGE by default); application level only.
- Token details (logo, description, links) go through `createTokenWithMetadata` as JSON in the `TokenMetadata` event (max 16 KiB); `src/lib/metadata.ts` validates everything read back.
- Profile names: `QMSProfiles` when `NEXT_PUBLIC_PROFILES_ADDRESS` is set, else localStorage. `FeesCard` shows "Earned so far" (summed from `Trade` events by `useFeeEarnings`) and claim boxes only when a fee is undelivered.
- Design: madang.fun palette and type (cream day theme default, navy night theme, one yellow accent `#f0dd48`, Black Han Sans for `.display`, IBM Plex Sans/Mono); tokens are CSS variables in `src/index.css`. Brand: `src/components/BrandLogo.tsx`.
- Documentation lives in `src/docs/*.ts` as data blocks with placeholders ({target}, {fee}, {launchpad}, {launchpadV2}, {lpVault}, {router}, {factory}, {dexRouter}, {dexFactory}, {wqms}, {profiles}, {origin}, {startCap}, {gradCap}) filled in `src/pages/DocsPage.tsx`. Update it when behaviour changes.
- Generated ABIs: `src/lib/launchpadAbi.ts` (from `forge inspect QMSLaunchpad abi --json`; V2 has the same shape plus a few getters in `src/lib/dexV2Abi.ts`), `src/lib/profilesAbi.ts`.

## API (`api/`, Vercel functions; shared code in `api/_lib`, imports use `.js` extensions)

`/api/tokens`, `/api/pairs`, `/api/finality`, `POST /api/agent/prepare-tx`, `POST /api/ai/generate-token`. Rules: DEX calldata only for V2 graduates (`409 dex_pool_unavailable` otherwise, `409 token_graduated` for graduated V1, `409 dex_not_supported` for V1 with `venue: "dex"`); denylisted pools are omitted; `createToken` defaults to V2 when configured. Contracts are never modified or deployed by the API.

## Deployed on Testnet 2

- Launchpad V1 `0x4053F9f5f94e0F5925Acc6B025c7C0193948a3E9`, Launchpad V2 `0xECcf19d86477F3b19076F66DE5A0c3c0e7D6fcEF` (vault `0xd69c16B88D5d6790770CDd9B8aBdA98BBB6E3B90`).
- DEX router `0xfD58CC73DFEe8Cd848fEEEDBC6E44f844F5E88F6`, factory `0xDA4f4E560A8CD1EaC53b19c0eE3AC230546b00Ec`, WQMS `0x60341e7303606Ed0E5B94a95B56a2150d2314432`.
- Legacy router `0xa0c48202614faB1F868Da14f852fDa380dedbbE3`, legacy factory `0x2375571576f09fA842483D5026E8A44779B8171d`.

## To run

```bash
bun install
bun run dev
bun run check
```

## Multi-asset trading (external QWAP)

- External QWAP (testnet.qwap.xyz) is separate from the launchpad's own DEX: router `0x59Ca…1cb1`, factory `0x2654…646b`, its own WQMS `0x9AA5…2c34`, assets USDC/USDT (6), WETH (18), WBTC (8). Its router is a Router02 fork with `WQMS()` instead of `WETH()`; native swaps keep the names `swapExactETHForTokens` / `swapExactTokensForETH`. Config and ABIs: `src/lib/qwap.ts` (env overrides `NEXT_PUBLIC_EXT_QWAP_*`).
- Routing (`src/lib/qwapRouting.ts`): reads pairs with `getPair`/`getReserves`, drops pools under 1,000 QMS depth, tries every path up to 3 pools with the router's `getAmountsOut`, best output wins. Pure helpers, no React.
- Trade flow (`src/lib/multiAsset.ts`, `multiAssetFlow.ts`, `components/trade/MultiAssetTrade.tsx`): two user-signed transactions; leg 1 result read from the receipt (WQMS `Withdrawal` log or the curve `Trade` log, balance delta as fallback); leg 2 re-quoted; 0.05 QMS gas reserve; exact approvals; unfinished trades saved in localStorage (`Resume`). `SwapPanel` shows the asset selector; QMS keeps `BuyForm`/`SellForm`/`DexSwap` untouched.
- USD (`src/lib/usd.ts`, `hooks/useMoney.ts`, `CurrencyToggle`): QMS price from the WQMS/USDC pool, other assets via their WQMS pools, `N/A` without a pool; never an oracle. Currency preference lives in `lib/preferences.tsx`.
- Swap page (`/qwap[/<token>]`, `src/pages/QwapPage.tsx`): Sell / Receive boxes (`components/swap/*`). `src/lib/swapPlan.ts` turns any pair into legs (`asset-to-qms`, `qms-to-asset`, `asset-to-asset`, `token-sell`, `token-buy`; two-leg plans always go through native QMS); `components/swap/useSwapRunner.ts` runs them with review between legs and a localStorage resume record.
- Tests: `bun run test:multi-asset` and `bun run test:swap-page` (anvil forks of the live chain).

