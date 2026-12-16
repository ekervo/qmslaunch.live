# QMS PAD

A token launchpad for QMS Testnet 2. Anyone can launch a token for 0.1 QMS, trade it on a bonding curve, and watch it graduate into the QWAP DEX with its liquidity burned once the curve collects its graduation target (1,000 QMS by default).


## What it does

- An About page (`/about`) explains the curve, graduation, the 10% to 1% anti-sniper fee, the 70/30 fee split and creator earnings, with a fee calculator and FAQ.
- Header with page tabs, search (name, ticker or address), faucet link, dark/light theme toggle and wallet connect.
- Built-in documentation (`/docs`) for this project: how it works, fees, graduation, creator earnings, contract reference and FAQ, with a sidebar and an on-page table of contents.
- A QWAP page (`/qwap`) lists every token launched here so users can swap them: graduated tokens through their QWAP pool, live tokens on their curve.
- Profile page (editable display name; shown in the Creator column instead of the wallet address. Public once the optional QMSProfiles registry is deployed, otherwise saved in your browser only) with your QMS balance, portfolio value, curve PnL, holdings, launched tokens, trade history and creator-fee claims
- Explore page with a Trending carousel (top tokens by 24h volume), tabs (Market cap, New, Active, Near graduation, Graduated), a "Has links" filter, search and list or grid view. Browse every launch in a sortable, searchable table (market cap, 24h volume, trades, 24h change, price graph, graduation progress), filtered by Live or Graduated.
- Create a token on one page (token details, links, launch terms): logo, name, ticker, description and X, Telegram and website links, with a live preview. The creation fee is 0.1 QMS by default. Details are saved in the launch transaction logs, with no server.
- Each token has its own page (`/token/<address>`) with a candlestick chart (market cap or price; 1m to 1D), price, market cap, 24h volume, holders, a full trades and holders history, the creator's description and links, a trust card and the swap box.
- Swap on the bonding curve while a token is live. After graduation the swap box trades through the QWAP router.
- Buy and sell on the curve with a slippage setting and a live quote.
- New tokens charge an anti-sniper trading fee that falls from 10.00% to 1.00% over the first 60 seconds.
- Trading fees split 70% to the token creator and 30% to the platform.
- When a curve has collected its graduation target (1,000 QMS by default, fixed per token at creation), the token graduates to the QWAP router and the LP tokens are burned. If automatic graduation does not complete, anyone can press "Graduate to Router".
- The contract owner can change the creation fee and graduation target for future tokens. Existing tokens keep their original target.
- The app prompts your wallet to add and switch to QMS Testnet 2 (chain ID 19480).

## Tech stack

- React 18, Vite, TypeScript, Tailwind CSS
- wagmi, viem, ConnectKit, lightweight-charts
- Solidity 0.8.28 with Foundry (contract in `contracts/QMSLaunchpad.sol`)

## Development

Prerequisites: [Bun](https://bun.sh) and [Foundry](https://book.getfoundry.sh).

```bash
bun install
cp .env.example .env     # then fill in the values below
bun run dev              # app on http://localhost:5173
bunx vite build          # production build
bun run contracts:setup  # only if lib/ is empty: reinstalls the Solidity dependencies
bun run contracts:build  # compile the contract
bun run contracts:test   # run the Foundry tests
bun run check            # lint and typecheck
```

### Environment variables

| Name | Purpose |
| --- | --- |
| `NEXT_PUBLIC_LAUNCHPAD_ADDRESS` | Deployed QMSLaunchpad address the app reads and writes. `VITE_LAUNCHPAD_ADDRESS` also works. |
| `NEXT_PUBLIC_QWAP_ROUTER_ADDRESS` | QWAP router address (shown in the footer). `VITE_QWAP_ROUTER_ADDRESS` also works. |
| `PRIVATE_KEY` | Deployment only. Throwaway testnet key that pays gas. |
| `PLATFORM_FEE_RECIPIENT` | Deployment only. Receives the creation fee and the platform share of trading fees. |
| `QWAP_ROUTER_ADDRESS` | Deployment only. QWAP router the launchpad graduates into (your own router address). |

### Deploy the contract to QMS Testnet 2

Get test QMS from https://faucet.testnet.qms.finance, set the three deployment variables in `.env`, then run:

```bash
bun run deploy:qms
```

> Solidity dependencies (OpenZeppelin and forge-std) are included in `lib/`, so `forge build` works without `npm install`. If `lib/` arrives empty, run `bun run contracts:setup` or `bash scripts/setup-contracts.sh`.

This runs `forge script` against `https://rpc.testnet.qms.finance` with chain ID 19480 and the `--legacy` gas flag. Copy the printed address into `NEXT_PUBLIC_LAUNCHPAD_ADDRESS` and restart `bun run dev`.

### Change launch parameters (owner only)

```bash
cast send $NEXT_PUBLIC_LAUNCHPAD_ADDRESS "setLaunchParams(uint256,uint256)" 1000ether 0.1ether \
  --rpc-url https://rpc.testnet.qms.finance --private-key $PRIVATE_KEY --legacy
```

The graduation target must be between 1 and 1,000,000 QMS and the creation fee at most 100 QMS.

Useful links: [QMSScan](https://testnet.qmsscan.io).


## Optional: public profile names

Deploy the small `QMSProfiles` registry with `bun run deploy:profiles` (needs `PRIVATE_KEY` in `.env`), then set `NEXT_PUBLIC_PROFILES_ADDRESS` to the printed address and restart the dev server. Anyone can then set a name on the Profile page (one small transaction) and it replaces their address in the Creator column for everyone. Names are self-chosen and not unique, so hover the name to see the full address.
