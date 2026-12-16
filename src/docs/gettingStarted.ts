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
        text: 'QMS PAD is a fair-launch token platform on QMS Testnet 2. Anyone can create a token in one transaction, and everyone trades it against the same bonding curve. When the curve has raised its target, the token graduates automatically to the QWAP DEX and its liquidity is burned.',
      },
      {
        t: 'p',
        text: 'There is no presale, no whitelist and no team allocation. Every token has a fixed supply of 1,000,000,000, and the creator earns 70% of every trading fee for the life of the curve.',
      },
      { t: 'callout', text: 'QMS PAD runs on testnet. Test QMS and every token launched here have no real value. See [Security and risks](/docs/security).' },
      { t: 'h2', text: 'In this section' },
      {
        t: 'ul',
        items: [
          '**[How it works](/docs/how-it-works)** follows one token from creation to graduation.',
          '**[Connect your wallet](/docs/connect-wallet)** adds QMS Testnet 2 and test QMS to your wallet.',
          '**[Launch a token](/docs/launch-a-token)** explains every field in the create form.',
          '**[Trade on the curve](/docs/trade-on-the-curve)** covers buying, selling and slippage.',
        ],
      },
      { t: 'h2', text: 'Key numbers' },
      {
        t: 'table',
        head: ['Item', 'Value'],
        rows: [
          ['Supply per token', '1,000,000,000 (18 decimals), fixed'],
          ['Sold on the curve', '800,000,000'],
          ['Reserved for DEX liquidity', '200,000,000'],
          ['Creation fee', '{fee} QMS (owner adjustable, one time)'],
          ['Graduation target', '{target} QMS raised on the curve (owner adjustable, fixed per token at creation)'],
          ['Trading fee', '10.00% at launch, falling 0.15% per second to 1.00% after 60 seconds'],
          ['Fee split', '70% creator, 30% platform'],
          ['LP tokens', 'Sent to 0x…dEaD at graduation (burned)'],
        ],
      },
    ],
  },
  {
    slug: 'how-it-works',
    title: 'How it works',
    group: 'Introduction',
    summary: 'The life of a token in four steps.',
    blocks: [
      { t: 'p', text: 'A token goes through four stages. The contract enforces each one, so nobody has to trust the creator or the platform.' },
      { t: 'h2', text: '1. Create' },
      {
        t: 'p',
        text: 'The creator pays the creation fee and picks a name and ticker. The contract mints the full 1,000,000,000 supply to itself, opens a bonding curve and prepares a locked liquidity pair on QWAP. A creator can also attach a description, links and a logo, which are saved in the launch transaction.',
      },
      { t: 'h2', text: '2. Trade on the curve' },
      {
        t: 'p',
        text: 'Buyers send QMS and receive tokens at the price set by the curve. Sellers return tokens and receive QMS. The price rises with every buy and falls with every sell. Each trade pays a trading fee that is split between the creator and the platform in the same transaction.',
      },
      { t: 'h2', text: '3. Graduate' },
      {
        t: 'p',
        text: 'When the curve has raised the token\'s graduation target (or all 800M curve tokens are sold), the contract adds the collected QMS and the 200M reserved tokens to the QWAP router as liquidity. The LP tokens are sent to the dead address, so the liquidity can never be removed. Curve trading stops.',
      },
      { t: 'h2', text: '4. Trade on QWAP' },
      {
        t: 'p',
        text: 'After graduation the token trades on the QWAP pool like any other DEX token. You can swap it from the [QWAP page](/qwap) or from the token page.',
      },
      { t: 'callout', text: 'Each token keeps the graduation target that was set when it was created. Later changes by the owner only affect new tokens.' },
    ],
  },
  {
    slug: 'connect-wallet',
    title: 'Connect your wallet',
    group: 'Getting started',
    summary: 'Add QMS Testnet 2 and get test QMS.',
    blocks: [
      { t: 'p', text: 'Use any browser wallet that supports custom EVM networks. Press **Connect wallet** in the header and approve the connection. The app then asks your wallet to add and switch to QMS Testnet 2. If you dismiss the prompt, use the **Switch network** button that appears in the banner.' },
      { t: 'h2', text: 'Network settings' },
      {
        t: 'table',
        head: ['Setting', 'Value'],
        rows: [
          ['Network name', 'QMS Testnet 2'],
          ['Chain ID', '19480 (0x4c18)'],
          ['RPC URL', 'https://rpc.testnet.qms.finance'],
          ['Currency symbol', 'QMS'],
          ['Block explorer', 'https://testnet.qmsscan.io'],
        ],
      },
      { t: 'h2', text: 'Get test QMS' },
      { t: 'p', text: 'Press **Test QMS** in the header to open the faucet, request QMS for your address and wait for it to arrive. Your balance appears in the header once the wallet is connected.' },
      { t: 'h2', text: 'Transactions on QMS' },
      {
        t: 'ul',
        items: [
          'Gas is paid in QMS, so keep a small balance for fees on top of what you want to trade.',
          'The app sets explicit fees with headroom so a rising base fee does not leave a transaction stuck.',
          'A transaction counts as confirmed as soon as it is in the latest block. The app does not wait for finality.',
        ],
      },
    ],
  },
  {
    slug: 'launch-a-token',
    title: 'Launch a token',
    group: 'Getting started',
    summary: 'Every field in the create form, and what it costs.',
    blocks: [
      { t: 'p', text: 'Open **Create** in the header. The form is one page with three sections, **Token details**, **Links** and **Launch terms**, plus a live preview of how your token appears on the board. The launch button is at the bottom.' },
      { t: 'h2', text: 'Token details and links' },
      {
        t: 'table',
        head: ['Field', 'Rules'],
        rows: [
          ['Logo', 'Optional. PNG, JPG, WEBP or GIF up to 2 MB. It is cropped to a square and resized to 128 px.'],
          ['Name', 'Required, up to 32 characters. Cannot be changed later.'],
          ['Ticker', 'Required, up to 10 letters or digits, saved in capitals. Cannot be changed later.'],
          ['Description', 'Optional, up to 256 characters.'],
          ['X', 'Optional. A handle such as @name or an x.com link.'],
          ['Telegram', 'Optional. A t.me link such as t.me/yourgroup.'],
          ['Website', 'Optional. A full http or https link.'],
        ],
      },
      { t: 'h2', text: 'Launch terms' },
      { t: 'p', text: 'The last section shows everything the contract applies to your token. You do not set these values, they are the same for every launch:' },
      {
        t: 'ul',
        items: [
          'Creation fee: {fee} QMS, paid once, sent to the platform when you confirm.',
          'Supply: 1,000,000,000 tokens, with 800,000,000 on the curve and 200,000,000 reserved for liquidity.',
          'Graduation: after {target} QMS is raised on the curve.',
          'Trading fee: 10% falling to 1% over the first 60 seconds, 70% to you and 30% to the platform.',
        ],
      },
      { t: 'p', text: 'Press **Launch token**, confirm in your wallet and wait for the transaction. You are taken to your new token page.' },
      { t: 'callout', text: 'Creating a token does not buy any of it for you. If you want to hold tokens, buy them from the curve after launch. The first minute has the highest trading fee.' },
    ],
  },
  {
    slug: 'trade-on-the-curve',
    title: 'Trade on the curve',
    group: 'Getting started',
    summary: 'Buy, sell, slippage and what the quote shows.',
    blocks: [
      { t: 'p', text: 'Open a token from **Explore**. While the token is live, the swap box trades against its bonding curve.' },
      { t: 'h2', text: 'Buy' },
      {
        t: 'ol',
        items: [
          'Enter the amount of QMS you want to spend, or press a quick amount.',
          'Check the quote: tokens you receive, the minimum after slippage and the trading fee.',
          'Press **Buy** and confirm in your wallet.',
        ],
      },
      { t: 'p', text: 'If your buy would push the curve past its graduation target, the contract only uses the QMS needed to fill the curve and refunds the rest to you in the same transaction. The quote shows this as a refund line.' },
      { t: 'h2', text: 'Sell' },
      {
        t: 'ol',
        items: [
          'Enter the number of tokens, or pick 25%, 50%, 75% or Max.',
          'The first sale asks for a token approval. This lets the launchpad take exactly the amount you sell.',
          'Confirm the sale in your wallet.',
        ],
      },
      { t: 'p', text: 'You can only sell back the tokens the curve has sold. The fee is taken from the QMS you would receive.' },
      { t: 'h2', text: 'Slippage' },
      { t: 'p', text: 'Slippage is the largest price change you accept between the quote and your transaction. The default is 2%. The transaction reverts if you would receive less than the minimum shown. Because the trading fee only falls over time, waiting a few seconds never makes a quote worse for fee reasons, but other traders can still move the price.' },
      { t: 'h2', text: 'After graduation' },
      { t: 'p', text: 'Curve buying and selling stop. The same swap box then trades through the QWAP router, see [Trade on QWAP](/docs/trade-on-qwap).' },
    ],
  },
]
