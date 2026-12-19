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
      { t: 'h2', text: 'Deploy the swap-capable DEX' },
      {
        t: 'p',
        text: 'The DEX is a standard UniswapV2-compatible set: **QMSPairV2** (constant-product pair with `swap`, `mint`, `burn`, `sync`, `skim` and an LP token), **QMSFactoryV2** and **QMSRouterV2** (the full Router02 surface, including fee-on-transfer variants, with `WETH()` returning WQMS). It deploys next to your existing contracts and does not change them.',
      },
      {
        t: 'code',
        code: 'PRIVATE_KEY=0x... forge script contracts/script/DeployDexV2.s.sol:DeployDexV2 \\\n  --rpc-url https://rpc.testnet.qms.finance --chain-id 19480 --broadcast --legacy',
      },
      {
        t: 'p',
        text: 'The script prints two lines. Put them in `.env` (and in your Vercel project settings), then restart the dev server:',
      },
      {
        t: 'code',
        code: 'NEXT_PUBLIC_DEX_FACTORY_V2_ADDRESS=0x...\nNEXT_PUBLIC_DEX_ROUTER_V2_ADDRESS=0x...',
      },
      { t: 'h2', text: 'Deploy Launchpad V2' },
      {
        t: 'p',
        text: '**QMSLaunchpadV2** is the launchpad whose graduations land in the new DEX. It is bound to the new factory, router and WQMS when it is deployed. It creates no pair while a curve is open: the pair address is only predicted, and transfers into it stay locked. When a token reaches its graduation target the contract creates the pair and adds the QMS and the 200M reserved tokens at the final curve price, then sends every LP token to a vault fixed at deployment (**QMSLPVault**, which has no way to move tokens out). Fees, the 60-second anti-sniper decay and the creator and platform split are unchanged. The existing V1 launchpad keeps working beside it.',
      },
      {
        t: 'code',
        code: 'PRIVATE_KEY=0x... PLATFORM_FEE_RECIPIENT=0xYourFeeWallet forge script contracts/script/DeployLaunchpadV2.s.sol:DeployLaunchpadV2 \\\n  --rpc-url https://rpc.testnet.qms.finance --chain-id 19480 --broadcast --legacy',
      },
      {
        t: 'code',
        code: 'NEXT_PUBLIC_LAUNCHPAD_V2_ADDRESS=0x...\nNEXT_PUBLIC_LP_VAULT_ADDRESS=0x...',
      },
      {
        t: 'p',
        text: 'With the V2 address set, new tokens are created on V2 by default (`createToken` in `prepare-tx` accepts `"launchpad": "v1"` or `"v2"`), `/api/tokens` lists both launchpads with a `launchpadVersion` per token, and only V2 graduates are offered DEX swaps. If a pool is donated to before graduation the contract neutralises it so the pool opens at the final curve price; the only unfixable case is a donation of at least the whole raise, which can only make the opening price higher.',
      },
      {
        t: 'callout',
        text: '**Hiding a pool is an application-level filter.** Pools on the denylist (`NEXT_PUBLIC_DEX_DENYLIST`, comma-separated token or pair addresses, plus the built-in default) are removed from the swap UI, the DEX quotes, the trade list and the API. This cannot stop anyone from calling the router or the pair directly on chain, and the liquidity itself is untouched.',
        tone: 'warn',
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
          '**Environment:** `DEEPSEEK_API_KEY` (optional), `OPENROUTER_API_KEY` (optional), `NEXT_PUBLIC_DEX_ROUTER_V2_ADDRESS` and `NEXT_PUBLIC_DEX_FACTORY_V2_ADDRESS` (optional, for DEX swaps), and the address variables listed in `.env.example`. Launchpad, legacy router, legacy factory and WQMS default to the Testnet 2 deployments.',
        ],
      },
    ],
  },
]
