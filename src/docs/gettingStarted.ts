import type { DocPage } from './types'

export const gettingStarted: DocPage[] = [
  {
    slug: 'overview',
    title: 'Overview',
    group: 'Introduction',
    summary: 'What QMS PAD is and how a token moves from launch to the DEX.',
    blocks: [
      {
        t: 'p',
        text: 'QMS PAD is a fair-launch token platform on QMS Testnet 2. Anyone can create a token in one transaction and everyone trades it against the same bonding curve. When the curve has raised its target, the token graduates to the QWAP DEX, where it keeps trading against real liquidity.',
      },
      {
        t: 'p',
        text: 'There is no presale, no whitelist and no team allocation. Every token has a fixed supply of 1,000,000,000. The creator earns 70% of every trading fee and the platform earns 30%, both paid in the same transaction as the trade.',
      },
      { t: 'callout', text: 'QMS PAD runs on testnet. Test QMS and every token launched here have no real value. See [Security and risks](/docs/security).' },
      { t: 'h2', text: 'What you can do' },
      {
        t: 'table',
        head: ['Page', 'What it is for'],
        rows: [
          ['Explore', 'Browse every launch: trending tokens, new tokens, tokens close to graduating, graduated tokens, with search, sorting and a list or grid view.'],
          ['Create', 'Launch a token with a logo, description and links. An AI assistant can draft the name, ticker and description for you.'],
          ['Token page', 'Candlestick chart, trade history, holders, the bonding curve, a trust summary and the swap box.'],
          ['QWAP', 'One place to swap any launched token. Live tokens use their curve, graduated tokens use their DEX pool.'],
          ['Profile', 'Your name, holdings, curve profit and loss, tokens you created, every trade you made and the fees you earned.'],
          ['Docs', 'This documentation, including the public developer API.'],
        ],
      },
      { t: 'h2', text: 'Read next' },
      {
        t: 'ul',
        items: [
          '**[How it works](/docs/how-it-works)** follows one token from creation to graduation.',
          '**[Connect your wallet](/docs/connect-wallet)** adds QMS Testnet 2 and test QMS to your wallet.',
          '**[Launch a token](/docs/launch-a-token)** explains every field of the create form.',
          '**[Fees](/docs/fees)** shows the fee schedule and exactly where each fee goes.',
          '**[Developer API](/docs/developer-api)** lets scripts and AI agents prepare transactions.',
        ],
      },
    ],
  },
  {
    slug: 'how-it-works',
    title: 'How it works',
    group: 'Introduction',
    summary: 'The life of a token: create, trade on the curve, graduate, swap on the DEX.',
    blocks: [
      { t: 'h2', text: 'The four stages' },
      {
        t: 'ol',
        items: [
          '**Create.** You pay the creation fee ({fee} QMS) and the contract mints 1,000,000,000 tokens. 800,000,000 are sold on the curve and 200,000,000 are held back for DEX liquidity.',
          '**Trade on the curve.** Anyone buys and sells against a constant-product bonding curve, so the price rises with every purchase and falls with every sale. A fee that starts at 10% and falls to 1% after 60 seconds protects the first minute against snipers.',
          '**Graduate.** When the curve has raised its graduation target ({target} QMS by default, or all 800,000,000 curve tokens are sold), buying and selling on the curve stop. The QMS raised and the 200,000,000 reserved tokens are added to the DEX as liquidity, and nobody can withdraw that liquidity.',
          '**Swap on the DEX.** The token now trades against its pool on QWAP. Tokens that graduated through Launchpad V2 swap in the app; see [Launchpad V1 and V2](/docs/launchpad-versions).',
        ],
      },
      { t: 'h2', text: 'Who gets what' },
      {
        t: 'table',
        head: ['Party', 'Receives'],
        rows: [
          ['Creator', '70% of every trading fee on the curve, paid to the creator wallet in each trade. Nothing is reserved for the creator in the supply.'],
          ['Platform', '30% of every trading fee, plus the one-time creation fee, paid to the platform fee wallet.'],
          ['Buyers and sellers', 'The tokens, or the QMS, at the curve price.'],
          ['The DEX pool', 'The QMS raised and 200,000,000 tokens, at the final price of the curve. The LP tokens are locked for good.'],
        ],
      },
      {
        t: 'callout',
        text: 'The price a token starts and graduates at depends on the graduation target. With a target of {target} QMS a new token starts at a market cap of about {startCap} QMS and graduates at about {gradCap} QMS. See [Bonding curve](/docs/bonding-curve).',
      },
    ],
  },
  {
    slug: 'connect-wallet',
    title: 'Connect your wallet',
    group: 'Getting started',
    summary: 'Add QMS Testnet 2 and get test QMS.',
    blocks: [
      { t: 'h2', text: 'Connect' },
      {
        t: 'p',
        text: 'Press **Connect wallet** in the header and choose your wallet. If your wallet is on another network the app asks it to switch to QMS Testnet 2 and adds the network when it is missing. You can also add it by hand:',
      },
      {
        t: 'table',
        head: ['Setting', 'Value'],
        rows: [
          ['Network name', 'QMS Testnet 2'],
          ['Chain ID', '19480'],
          ['RPC URL', 'https://rpc.testnet.qms.finance'],
          ['Currency symbol', 'QMS (18 decimals)'],
          ['Block explorer', 'https://testnet.qmsscan.io'],
        ],
      },
      { t: 'h2', text: 'Get test QMS' },
      { t: 'p', text: 'Press **Test QMS** in the header to open the faucet. Launching costs the creation fee plus gas, and gas is paid in QMS too.' },
      { t: 'h2', text: 'How transactions are confirmed' },
      {
        t: 'p',
        text: 'The app watches the **latest** block, so a launch, buy or sell is confirmed as soon as it is included. It does not wait for the separate finality layer. See [Quantum-resistant finality](/docs/quantum-finality) and the finality badge in the header.',
      },
    ],
  },
  {
    slug: 'launch-a-token',
    title: 'Launch a token',
    group: 'Getting started',
    summary: 'Every field of the create form, the AI assistant and what is recorded onchain.',
    blocks: [
      { t: 'p', text: 'Open **Create** in the header. The form is one page with three sections and a live preview of how your token will look on Explore.' },
      { t: 'h2', text: 'AI assistant' },
      {
        t: 'p',
        text: 'Type an idea such as "a sleepy moon cat that loves tacos" into the **Generate with AI** bar and press the button. The assistant fills the name, ticker and description, shows a few tags, and warns when the ticker is already used. You can edit everything before launching. It is a suggestion tool: nothing is sent to the chain until you press Launch.',
      },
      { t: 'h2', text: 'Token details' },
      {
        t: 'table',
        head: ['Field', 'Rules'],
        rows: [
          ['Logo', 'Optional. PNG, JPG, WEBP or GIF up to 2 MB. It is resized to 128 px and stored inside the launch transaction.'],
          ['Name', 'Up to 32 characters.'],
          ['Ticker', 'Up to 10 letters or digits. Tickers are not unique onchain, so check Explore first.'],
          ['Description', 'Up to 256 characters of plain text.'],
        ],
      },
      { t: 'h2', text: 'Links' },
      { t: 'p', text: 'X, Telegram and website are optional. Only http and https links are shown to visitors.' },
      { t: 'h2', text: 'Launch terms' },
      {
        t: 'p',
        text: 'The last section summarises what the contract will do: the creation fee ({fee} QMS, one time), the supply split, the graduation target ({target} QMS), the starting and graduation market caps and the fee schedule. Press **Launch token** and confirm in your wallet.',
      },
      { t: 'h2', text: 'What is recorded onchain' },
      {
        t: 'ul',
        items: [
          'The name and ticker are stored in the contract and can never be changed.',
          'The description, links and logo are written once to a transaction log (an event) next to the creation. They cost no storage, and the app reads them back from that log. This is also why they cannot be edited later.',
          'You become the creator. From now on you receive 70% of every trading fee on your token.',
          'Creating a token does not buy any of it. You trade it like everyone else.',
        ],
      },
      {
        t: 'callout',
        text: 'The creation fee goes to the platform fee wallet immediately. If you also want some of your own token, buy it after launching, at the curve price and fee like anyone else.',
      },
    ],
  },
  {
    slug: 'trade-on-the-curve',
    title: 'Trade on the curve',
    group: 'Getting started',
    summary: 'Buy and sell with live quotes, slippage and the anti-sniper fee.',
    blocks: [
      { t: 'callout', text: 'You can also pay with or receive USDC, USDT, WETH or WBTC. See [Multi-asset trading](/docs/multi-asset-trading). QMS works as described here.', tone: 'info' },
      { t: 'p', text: 'Open a token from Explore or QWAP. The swap box has a **Buy** and a **Sell** tab and a slippage setting.' },
      { t: 'h2', text: 'Buy' },
      {
        t: 'ol',
        items: [
          'Enter how much QMS to spend, or pick one of the quick amounts.',
          'The box shows the tokens you receive, the minimum you accept after slippage, and the fee in force right now.',
          'Press **Buy** and confirm. The fee is taken from the QMS you send.',
        ],
      },
      {
        t: 'p',
        text: 'A buy that would raise more than the curve still needs is cut off at the graduation target and the excess QMS is refunded to you in the same transaction.',
      },
      { t: 'h2', text: 'Sell' },
      {
        t: 'ol',
        items: [
          'Enter how many tokens to sell, or pick 25%, 50%, 75% or 100% of your balance.',
          'The first sale needs an **approval** so the launchpad can take your tokens. The app sends it for you, then the sale.',
          'You receive QMS minus the fee. You can only sell back what has been bought on the curve.',
        ],
      },
      { t: 'h2', text: 'Slippage' },
      {
        t: 'p',
        text: 'Slippage is the worst price you accept. If the price moves further than that before your transaction lands, it reverts and you pay only gas. The fee only ever falls during the first minute, so waiting never makes a quote worse because of the fee. Other traders can still move the price.',
      },
      { t: 'h2', text: 'When the curve is full' },
      {
        t: 'p',
        text: 'Curve buying and selling stop. If graduation did not complete automatically, a **Graduate** button appears and anyone can press it. After that the token trades on QWAP; see [Trade on QWAP](/docs/trade-on-qwap).',
      },
    ],
  },
  {
    slug: 'multi-asset-trading',
    title: 'Multi-asset trading',
    group: 'Getting started',
    summary: 'Pay with or receive USDC, USDT, WETH or WBTC when you buy or sell a launchpad token.',
    blocks: [
      {
        t: 'p',
        text: 'Besides QMS, the swap box accepts **USDC, USDT, WETH and WBTC**. Pick the asset in **Pay with** (buy) or **Receive as** (sell). QMS stays the default and works exactly as before. The extra assets are swapped through the **external QWAP DEX**, a separate set of contracts from the launchpad and its own DEX.',
      },
      { t: 'h2', text: 'Two transactions, both yours' },
      {
        t: 'p',
        text: 'There is no new contract: the trade is two ordinary transactions signed by your own wallet, with a review between them.',
      },
      {
        t: 'table',
        head: ['', 'Buy with USDC (or USDT, WETH, WBTC)', 'Sell for USDC (or USDT, WETH, WBTC)'],
        rows: [
          ['1', 'Approve the exact amount of the asset (only if needed)', 'Approve the exact amount of the token (only if needed)'],
          ['2', 'Swap the asset to QMS on QWAP', 'Sell the token for QMS on its curve or pool'],
          ['3', 'You review a new quote, then confirm: buy the token with that QMS', 'You review a new quote, then confirm: swap that QMS to the asset on QWAP'],
          ['4', 'Confirmed, then Finalized', 'Confirmed, then Finalized'],
        ],
      },
      {
        t: 'ul',
        items: [
          'After the first swap the app reads the **real amount received** from the transaction, quotes the second step again and waits for you. Only the QMS from this trade can be used, and **0.05 QMS stays in your wallet for gas**. Your whole balance is never used.',
          'Approvals are for the **exact amount** of the trade, never unlimited.',
          'Every transaction is simulated before your wallet is asked to sign. A step that would fail is not sent.',
          'Each step has your slippage limit and a 20 minute deadline. Each transaction hash links to QMSScan, and **Finalized** is shown once the chain finalizes the block (see [Quantum-resistant finality](/docs/quantum-finality)).',
        ],
      },
      { t: 'h2', text: 'Smart routing' },
      {
        t: 'p',
        text: 'For the QWAP part the app reads the QWAP factory and router (`getPair`, `getReserves`, `getAmountsOut`), builds every route of up to three pools (for example USDC to QMS, or USDC to USDT to QMS) and picks the one that pays the most. Pools shallower than **1,000 QMS** of liquidity are never used, so a thin pool cannot give you a bad price. The box shows the route, estimated output, minimum received, price impact, the network fee estimate, the trading fees (0.3% per QWAP pool plus the curve or pool fee of the token) and your slippage.',
      },
      { t: 'h2', text: 'If a step fails' },
      {
        t: 'ul',
        items: [
          '**Wallet rejection or a failed first step:** nothing is lost. The asset or token is still in your wallet and you can try again.',
          '**First step done, second step fails or is closed:** the QMS from the first step is in your wallet. The unfinished trade is saved in this browser and the swap box offers **Resume trade**, with your balances shown, so you can finish at a fresh quote.',
          '**Not enough QMS for gas, wrong network, expired deadline or a price that moved past your slippage:** the button says so before anything is signed.',
        ],
      },
      { t: 'h2', text: 'Which tokens work' },
      {
        t: 'ul',
        items: [
          'Any token on its **bonding curve**, from Launchpad V1 or V2.',
          'A graduated **Launchpad V2** token with funded liquidity on the launchpad DEX. The second step then uses that pool.',
          'A graduated **Launchpad V1** token still shows the disabled notice: its pool has no swap function. See [Launchpad V1 and V2](/docs/launchpad-versions).',
        ],
      },
      { t: 'h2', text: 'Estimated Testnet USD' },
      {
        t: 'p',
        text: 'The **QWAP** page is the same thing in one box: **Sell** any asset or launchpad token and **Receive** any other, with a searchable token list that shows your balances and their value. A pair such as USDC to a launchpad token, or one launchpad token to another, is two transactions through QMS, signed and reviewed one at a time. A saved unfinished swap offers **Resume swap** when you return.',
      },
      {
        t: 'p',
        text: 'The **QMS / USD** switch on Explore, token pages and Profile shows prices, market cap, volume and your portfolio in dollars. The QMS price is read from the **WQMS/USDC pool on QWAP**; WETH, WBTC and USDT are priced through their own WQMS pools. Nothing is hardcoded. If no usable pool exists, the value reads **N/A**. These are testnet estimates, not an oracle, and must not be used for lending or any real decision.',
      },
      {
        t: 'p',
        text: 'The **Portfolio** card on [your profile](/docs/your-profile) lists QMS, WQMS, USDC, USDT, WETH, WBTC and your launchpad tokens with their value and a Swap shortcut, and refreshes after every trade.',
      },
      { t: 'h2', text: 'External QWAP contracts' },
      {
        t: 'table',
        head: ['Item', 'Address', 'Decimals'],
        rows: [
          ['QWAP router (UniswapV2 Router02 fork; `WQMS()` instead of `WETH()`)', '{extRouter}', ''],
          ['QWAP factory', '{extFactory}', ''],
          ['WQMS (QWAP)', '{extWqms}', '18'],
          ['USDC', '{usdc}', '6'],
          ['USDT', '{usdt}', '6'],
          ['WETH', '{weth}', '18'],
          ['WBTC', '{wbtc}', '8'],
        ],
      },
      {
        t: 'callout',
        text: 'These contracts belong to QWAP. QMS PAD never mints these assets, never creates or changes QWAP pools and never asks for a private key or seed phrase. Everything is signed in your wallet.',
        tone: 'info',
      },
    ],
  },
  {
    slug: 'your-profile',
    title: 'Your profile',
    group: 'Getting started',
    summary: 'Name, portfolio, tokens, trades and fees in one place.',
    blocks: [
      { t: 'p', text: 'Open **Profile** in the header and connect your wallet.' },
      {
        t: 'table',
        head: ['Section', 'What it shows'],
        rows: [
          ['Name', 'A display name you choose with the pencil button, up to 24 characters. It replaces your address in the Creator column of Explore and on your token pages.'],
          ['Balance and portfolio', 'Your QMS balance and the value of the launched tokens you hold at their last curve price.'],
          ['Curve PnL', 'Profit or loss from your bonding-curve trades. DEX swaps and plain transfers are not counted.'],
          ['Holdings, Created, Trades', 'The tokens you hold, the tokens you launched and every curve trade you made.'],
          ['Fees', 'What you have earned from trading fees, and a claim box only when a fee could not be delivered. See [Creator earnings](/docs/creator-earnings).'],
        ],
      },
      { t: 'h2', text: 'About names' },
      {
        t: 'p',
        text: 'When the team has deployed the public name registry, saving a name is one small transaction and everyone sees it. Without the registry the name is saved in your browser only. Names are labels you pick, not verified identities, and several wallets can use the same one. Always check the address.',
      },
    ],
  },
]
