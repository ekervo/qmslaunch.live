import type { DocPage } from './types'

export const developers: DocPage[] = [
  {
    slug: 'developer-api',
    title: 'Developer API',
    group: 'Developers',
    summary: 'Public JSON endpoints for reading launches and preparing transactions from code or from an AI agent.',
    blocks: [
      {
        t: 'p',
        text: 'The launchpad ships a small HTTP API next to the app. Everything is JSON, the read endpoints are cached for a few seconds, and the endpoints for agents allow requests from any origin (CORS). **Nothing here signs or sends a transaction.** You get unsigned transactions back and sign them with your own wallet.',
      },
      { t: 'h2', text: 'Network and contracts' },
      {
        t: 'table',
        head: ['Item', 'Value'],
        rows: [
          ['Chain ID', '19480 (QMS Testnet 2)'],
          ['RPC', 'https://rpc.testnet.qms.finance'],
          ['Explorer', 'https://testnet.qmsscan.io'],
          ['QMSLaunchpad V1 (immutable, bound to the legacy router)', '{launchpad}'],
          ['QMSLaunchpad V2 (pair created at graduation, LP locked in a vault; NEXT_PUBLIC_LAUNCHPAD_V2_ADDRESS)', '{launchpadV2}'],
          ['QMSRouterV2, legacy (the launchpad graduates into it; addLiquidityETH only)', '{router}'],
          ['QMSFactoryV2, legacy (pairs have no swap function)', '{factory}'],
          ['QMSRouterV2, swap-capable DEX (NEXT_PUBLIC_DEX_ROUTER_V2_ADDRESS)', '{dexRouter}'],
          ['QMSFactoryV2, swap-capable DEX (NEXT_PUBLIC_DEX_FACTORY_V2_ADDRESS)', '{dexFactory}'],
          ['WQMS', '{wqms}'],
        ],
      },
      { t: 'h2', text: 'Endpoints' },
      {
        t: 'table',
        head: ['Endpoint', 'Method', 'What it does'],
        rows: [
          ['/api/tokens', 'GET', 'Launches from the launchpad, newest first, with curve progress, price and market cap.'],
          ['/api/pairs', 'GET', 'Trading pairs from the legacy factory and the swap-capable DEX factory, with reserves, liquidity and `swapSupported`.'],
          ['/api/finality', 'GET', 'The latest block next to the latest finalized block.'],
          ['/api/agent/prepare-tx', 'POST', 'Unsigned transaction for createToken, buy or sell, on the curve or on the DEX pool.'],
          ['/api/ai/generate-token', 'POST', 'Token name, ticker and description from an idea. Used by the Create page.'],
        ],
      },
      { t: 'h2', text: 'List launches' },
      {
        t: 'p',
        text: '`limit` (1 to 100, default 50), `offset` and `graduated=true|false` are optional. Add `address=0x...` to fetch one launch. Results are cached for 5 seconds. Amounts are decimal strings in QMS or tokens.',
      },
      {
        t: 'code',
        code: 'curl "{origin}/api/tokens?limit=5&graduated=false"\ncurl "{origin}/api/tokens?address=0xdf15D473c15C4A2BD7a39759c5e9bD9B4De7A7aD"',
      },
      {
        t: 'code',
        code: '{\n  "chainId": 19480,\n  "launchpad": "0x4053...a3E9",\n  "creationFeeQms": "0.1",\n  "graduationTargetQms": "1000",\n  "total": 2,\n  "tokens": [{\n    "address": "0xdf15...A7aD",\n    "name": "MOON CAT",\n    "symbol": "MCAT",\n    "creator": "0x71EA...30E2",\n    "graduated": false,\n    "progress": 0,\n    "priceQms": "0.000000312499999999",\n    "marketCapQms": "312.499999999"\n  }]\n}',
      },
      { t: 'h2', text: 'List pairs' },
      {
        t: 'p',
        text: 'Pairs come from two factories. The legacy factory has no length getter, so its pairs are read by index until the first empty slot; they are always `swapSupported: false` with `swapBlockedReason: "legacy_pool"`. The swap-capable DEX factory lists every visible pair as `source: "v2"`. `swapSupported` is `true` **only** for a funded pool of a token that graduated through Launchpad V2 and whose pair is the one that launchpad created; any other pair says why in `swapBlockedReason` (`not_launchpad_v2`, `not_graduated` or `no_liquidity`). Pools on the denylist are left out of the list and of `v2Total`. `limit` and `offset` apply per factory.',
      },
      { t: 'code', code: 'curl "{origin}/api/pairs?limit=20"' },
      { t: 'h2', text: 'Finality' },
      { t: 'code', code: 'curl "{origin}/api/finality"' },
      {
        t: 'code',
        code: '{\n  "chainId": 19480,\n  "latest":    { "number": "153763", "timestamp": 1797556326 },\n  "finalized": { "number": "153761", "timestamp": 1797556323 },\n  "lagBlocks": 2,\n  "lagSeconds": 3,\n  "status": "finalizing",\n  "scheme": { "name": "QMS v1 hybrid finality", "signatures": ["ML-DSA-44", "Ed25519"] }\n}',
      },
      {
        t: 'p',
        text: 'The header badge and the footer of the Explore page read this endpoint every 10 seconds. See [Quantum-resistant finality](/docs/quantum-finality) for what the signatures mean.',
      },
      { t: 'h2', text: 'Prepare a transaction for an agent' },
      {
        t: 'p',
        text: 'Send `POST /api/agent/prepare-tx` with an `action`. The answer has the shape `{ chainId, rpcUrl, tx: { to, data, value }, summary }` plus `details`, `warnings`, and a `simulation` result when you pass the signing wallet. `value` is a hex amount of QMS in wei.',
      },
      { t: 'h3', text: 'Create a token' },
      {
        t: 'code',
        code: 'curl -X POST {origin}/api/agent/prepare-tx \\\n  -H "Content-Type: application/json" \\\n  -d \'{\n    "action": "createToken",\n    "name": "Agent Cat",\n    "symbol": "ACAT",\n    "description": "Launched by an agent",\n    "creator": "0xYourWallet"\n  }\'',
      },
      {
        t: 'p',
        text: 'The transaction carries the creation fee ({fee} QMS) as its value. `description`, `x`, `telegram` and `website` are optional and stored in the launch transaction logs, just like on the Create page.',
      },
      { t: 'h3', text: 'Buy on the curve' },
      {
        t: 'code',
        code: 'curl -X POST {origin}/api/agent/prepare-tx \\\n  -H "Content-Type: application/json" \\\n  -d \'{\n    "action": "buy",\n    "tokenAddress": "0xdf15D473c15C4A2BD7a39759c5e9bD9B4De7A7aD",\n    "amountQms": "1",\n    "slippageBps": 100,\n    "account": "0xYourWallet"\n  }\'',
      },
      {
        t: 'p',
        text: '`minTokensOut` is optional. When it is missing the endpoint quotes the curve and applies `slippageBps` (default 100, which is 1%). `account` is optional and turns on the gas simulation.',
      },
      { t: 'h3', text: 'Sell on the curve' },
      {
        t: 'code',
        code: 'curl -X POST {origin}/api/agent/prepare-tx \\\n  -H "Content-Type: application/json" \\\n  -d \'{\n    "action": "sell",\n    "tokenAddress": "0xdf15D473c15C4A2BD7a39759c5e9bD9B4De7A7aD",\n    "tokenAmount": "1000000",\n    "account": "0xYourWallet"\n  }\'',
      },
      {
        t: 'p',
        text: 'A sell needs the launchpad to be allowed to take the tokens. When the wallet has not approved enough, the answer lists an `approve` transaction under `requires`. Send that first, then send `tx`.',
      },
      { t: 'h3', text: 'Sign and send' },
      {
        t: 'code',
        code: "const prepared = await (await fetch('{origin}/api/agent/prepare-tx', {\n  method: 'POST',\n  headers: { 'Content-Type': 'application/json' },\n  body: JSON.stringify({ action: 'buy', tokenAddress, amountQms: '1', account: wallet.account.address }),\n})).json()\n\nfor (const step of prepared.requires ?? []) {\n  await wallet.sendTransaction({ to: step.tx.to, data: step.tx.data, value: 0n })\n}\nconst hash = await wallet.sendTransaction({\n  to: prepared.tx.to,\n  data: prepared.tx.data,\n  value: BigInt(prepared.tx.value),\n  gas: prepared.tx.gas ? BigInt(prepared.tx.gas) : undefined,\n})",
      },
      { t: 'h3', text: 'Rules and errors' },
      {
        t: 'ul',
        items: [
          'A token that already graduated returns `409 token_graduated` (see below). Its curve is closed.',
          'A full curve returns `409 pending_graduation`. Anyone can then call `graduate(token)` on the launchpad.',
          'Unknown tokens return `404`, bad input returns `400`, and too many requests return `429` (60 per minute per IP).',
          'Never send a private key or seed phrase to this API. It does not need one and ignores unknown fields.',
          'Always check `simulation` and `warnings` before you sign.',
        ],
      },
      { t: 'h3', text: 'DEX swaps on the QWAP pool' },
      {
        t: 'p',
        text: 'A token that **graduated through Launchpad V2** trades on its own pool on the swap-capable DEX. Once that pool holds liquidity, `buy` and `sell` return real calldata for **QMSRouterV2** (`swapExactETHForTokens` and `swapExactTokensForETH`) with `route: "dex"`. DEX swaps need `account` (the signer) or `recipient`; you can set `deadlineSeconds` (60 to 3600, default 1200). Tokens from Launchpad V1 never get V2 swaps, even if someone opens a pool for them, and a pool on the denylist answers as if it did not exist.',
      },
      {
        t: 'code',
        code: 'curl -X POST {origin}/api/agent/prepare-tx \\\n  -H "Content-Type: application/json" \\\n  -d \'{ "action": "buy", "venue": "dex", "tokenAddress": "0x...", "amountQms": "1", "account": "0xYourWallet", "slippageBps": 100 }\'\n\ncurl -X POST {origin}/api/agent/prepare-tx \\\n  -H "Content-Type: application/json" \\\n  -d \'{ "action": "sell", "venue": "dex", "tokenAddress": "0x...", "tokenAmount": "5000", "account": "0xYourWallet" }\'',
      },
      {
        t: 'p',
        text: 'The buy response has `tx.to` set to the router, `tx.value` set to the QMS you pay, the pool, the quote, the minimum after slippage and the price impact in `details`. A sell lists the token `approve` for the router under `requires` when the allowance is too low. Both include a gas simulation when you pass `account`.',
      },
      { t: 'h3', text: 'Launchpad V1 tokens: 409 token_graduated' },
      {
        t: 'p',
        text: 'Launchpad V1 is immutable and graduates into the **legacy** pool. Those pairs, made by the first QMSFactoryV2, can hold liquidity and report `getReserves` but have no `swap` function, and the legacy QMSRouterV2 only has `addLiquidityETH`. For a graduated V1 token `prepare-tx` therefore always returns `409 token_graduated` instead of calldata that would revert, even if a pool for it exists on the new DEX. The Swap panel shows the same state with its button disabled: **Graduated DEX Swap pending Router V2 upgrade**.',
      },
      {
        t: 'code',
        code: '{\n  "error": "token_graduated",\n  "message": "Graduated DEX Swap pending Router V2 upgrade. This token has no liquidity on the new DEX, and its legacy QWAP pair has no swap function.",\n  "pair": "0x...",\n  "router": "{router}",\n  "dexSwap": {\n    "supported": false,\n    "newDexConfigured": true,\n    "reason": "Legacy QMSFactoryV2 pairs expose getReserves and mint only; the legacy QMSRouterV2 exposes addLiquidityETH only."\n  }\n}',
      },
      {
        t: 'p',
        text: 'Other responses: `409 dex_not_supported` (a V1 token asked for `venue: "dex"` while its curve is still open), `409 dex_pool_unavailable` (a V2 token that has no funded pool yet, or whose pool is not offered) and `409 pending_graduation` (the curve is full, call `graduate(token)`). Unknown tokens answer `404 token_not_found`.',
      },
      { t: 'h2', text: 'Launchpad versions in the API' },
      {
        t: 'p',
        text: 'With `NEXT_PUBLIC_LAUNCHPAD_V2_ADDRESS` set, new tokens are created on Launchpad V2 by default (`createToken` accepts `"launchpad": "v1"` or `"v2"`), `/api/tokens` lists both launchpads with a `launchpadVersion` per token, and only V2 graduates are offered DEX swaps. Pools on the denylist are removed from every response. Deploying the contracts is covered in [Deploy and operate](/docs/deploy-and-operate).',
      },
      { t: 'h2', text: 'AI token ideas' },
      {
        t: 'p',
        text: '`POST /api/ai/generate-token` with `{ "prompt": "a sleepy moon cat that loves tacos" }` returns `{ name, symbol, description, tags, isDuplicate }`. It uses DeepSeek when `DEEPSEEK_API_KEY` is set, OpenRouter when only `OPENROUTER_API_KEY` is set, and a built-in suggestion when there is no key. `isDuplicate` is true when a launch on this launchpad already uses the ticker.',
      },
      { t: 'code', code: 'curl -X POST {origin}/api/ai/generate-token \\\n  -H "Content-Type: application/json" \\\n  -d \'{ "prompt": "a sleepy moon cat that loves tacos" }\'' },
      {
        t: 'callout',
        text: 'This endpoint holds your AI key, so it only answers the site itself (no CORS headers) and allows 10 requests per minute per IP. The counter lives in each server instance, so treat it as protection against casual abuse.',
        tone: 'info',
      },
      { t: 'h2', text: 'Run and deploy' },
      {
        t: 'ul',
        items: [
          '**Locally:** `bun run dev` serves the files in the `api/` folder at `/api/...` next to the app. Put keys in `.env`.',
          '**On Vercel:** import the repository. The app builds as static files and every file in `api/` becomes a serverless function. `vercel.json` keeps page routes working.',
          '**Environment:** see the full table in [Deploy and operate](/docs/deploy-and-operate).',
        ],
      },
    ],
  },
  {
    slug: 'deploy-and-operate',
    title: 'Deploy and operate',
    group: 'Developers',
    summary: 'Environment variables, deployment order, operating the contracts and running the tests.',
    blocks: [
      { t: 'h2', text: 'Set up' },
      {
        t: 'ol',
        items: [
          'Install Bun and Foundry. Run `bun install`.',
          'Copy `.env.example` to `.env` and fill it in. Keep `PRIVATE_KEY` and API keys only in `.env`. It is never committed.',
          'Run `bun run dev`. If `forge build` cannot find a library, run `bun run contracts:setup`.',
        ],
      },
      { t: 'h2', text: 'Environment variables' },
      {
        t: 'table',
        head: ['Variable', 'Purpose'],
        rows: [
          ['`NEXT_PUBLIC_LAUNCHPAD_ADDRESS`', 'Launchpad V1 (immutable).'],
          ['`NEXT_PUBLIC_LAUNCHPAD_V2_ADDRESS`', 'Launchpad V2. New tokens are created here when it is set.'],
          ['`NEXT_PUBLIC_LP_VAULT_ADDRESS`', 'The V2 LP vault, shown in the interface.'],
          ['`NEXT_PUBLIC_DEX_ROUTER_V2_ADDRESS`, `NEXT_PUBLIC_DEX_FACTORY_V2_ADDRESS`', 'The swap-capable DEX router and factory.'],
          ['`NEXT_PUBLIC_QWAP_ROUTER_ADDRESS`, `NEXT_PUBLIC_QMS_FACTORY_V2_ADDRESS`', 'The legacy router and factory V1 graduates into.'],
          ['`NEXT_PUBLIC_WQMS_ADDRESS`', 'Wrapped QMS. Defaults to the Testnet 2 deployment.'],
          ['`NEXT_PUBLIC_EXT_QWAP_ROUTER_ADDRESS`, `..._FACTORY_ADDRESS`, `..._WQMS_ADDRESS`, `..._USDC_ADDRESS`, `..._USDT_ADDRESS`, `..._WETH_ADDRESS`, `..._WBTC_ADDRESS`', 'Optional overrides for the external QWAP DEX and its assets used by multi-asset trading. They default to the testnet.qwap.xyz deployment and are separate from the launchpad DEX above.'],
          ['`NEXT_PUBLIC_PROFILES_ADDRESS`', 'The optional name registry. Without it names stay in the browser.'],
          ['`NEXT_PUBLIC_DEX_DENYLIST`', 'Comma-separated token or pair addresses to hide (application level only).'],
          ['`DEEPSEEK_API_KEY`, `OPENROUTER_API_KEY`', 'Optional keys for the AI assistant. Server side only. Without a key a built-in suggestion is used.'],
          ['`PRIVATE_KEY`', 'The deployer key. Used only by the deploy scripts.'],
          ['`PLATFORM_FEE_RECIPIENT`', 'Required by the Launchpad V2 script: the wallet that receives platform fees.'],
          ['`QWAP_ROUTER`, `FACTORY`, `WQMS_ADDRESS`, `LP_VAULT`', 'Optional overrides for the Launchpad V2 script. The first three default to the Testnet 2 DEX. An unset `LP_VAULT` deploys a new vault.'],
          ['`FEE_TO_SETTER`, `ALLOW_ANY_CHAIN`', 'Optional for the DEX script. `ALLOW_ANY_CHAIN=true` lets a script run on a local chain.'],
        ],
      },
      { t: 'h2', text: 'Deployment order' },
      {
        t: 'ol',
        items: [
          '**The DEX.** `bun run deploy:dex` deploys QMSFactoryV2 and QMSRouterV2 bound to WQMS and prints `NEXT_PUBLIC_DEX_FACTORY_V2_ADDRESS` and `NEXT_PUBLIC_DEX_ROUTER_V2_ADDRESS`.',
          '**Launchpad V2.** `bun run deploy:launchpad-v2` (needs `PLATFORM_FEE_RECIPIENT`) deploys the launchpad bound to that factory, router and WQMS, together with the permanent LP vault, and prints `NEXT_PUBLIC_LAUNCHPAD_V2_ADDRESS` and `NEXT_PUBLIC_LP_VAULT_ADDRESS`.',
          '**Name registry (optional).** `bun run deploy:profiles` prints `NEXT_PUBLIC_PROFILES_ADDRESS`.',
          'Put the printed lines in `.env` and in your Vercel project settings, then restart the dev server.',
        ],
      },
      {
        t: 'code',
        code: 'PRIVATE_KEY=0x... bun run deploy:dex\nPRIVATE_KEY=0x... PLATFORM_FEE_RECIPIENT=0xYourFeeWallet bun run deploy:launchpad-v2\nPRIVATE_KEY=0x... bun run deploy:profiles',
      },
      {
        t: 'callout',
        text: 'The scripts only run on chain ID 19480 unless `ALLOW_ANY_CHAIN=true`. The launchpad constructors check that the router, factory and WQMS belong together and refuse to deploy otherwise. An LP vault must be a contract (or the burn address).',
      },
      { t: 'h2', text: 'Check a deployment' },
      {
        t: 'code',
        code: 'cast call {launchpadV2} "qwapRouter()(address)" --rpc-url https://rpc.testnet.qms.finance\ncast call {launchpadV2} "factory()(address)" --rpc-url https://rpc.testnet.qms.finance\ncast call {launchpadV2} "lpVault()(address)" --rpc-url https://rpc.testnet.qms.finance\ncast call {launchpadV2} "creationFee()(uint256)" --rpc-url https://rpc.testnet.qms.finance',
      },
      { t: 'h2', text: 'Operate' },
      {
        t: 'table',
        head: ['Task', 'How'],
        rows: [
          ['Change the default creation fee or graduation target', '`cast send <launchpad> "setLaunchParams(uint256,uint256)" <targetWei> <feeWei> --legacy ...` as the owner. Only tokens created afterwards are affected.'],
          ['Hand over ownership of V2', '`transferOwnership(newOwner)`, then `acceptOwnership()` from the new owner.'],
          ['Collect platform fees that could not be delivered', 'Connect the platform fee wallet and use the claim box on Profile, or call `claimPlatformFees(recipient)`.'],
          ['Hide a pool in the app', 'Add its token or pair address to `NEXT_PUBLIC_DEX_DENYLIST` and redeploy the app. This does not touch the chain.'],
        ],
      },
      { t: 'h2', text: 'Tests' },
      {
        t: 'ul',
        items: [
          '`forge test -j 1` runs the contract suites. Use `-j 1`: two deploy-script tests share process environment variables.',
          '`bun run test:e2e` starts a local chain and checks, through the API, that V1 tokens stay `409`, a hidden pool disappears, and a V2 token graduates, locks its LP in the vault and swaps both ways.',
          '`bun run check` runs the linter and the type checker, and `bun run build` makes the production build.',
        ],
      },
      { t: 'h2', text: 'Deploy the app' },
      {
        t: 'p',
        text: 'The app builds as static files and every file in `api/` becomes a serverless function on Vercel. Set the same environment variables in the project settings. `vercel.json` keeps page routes working.',
      },
    ],
  },
]
