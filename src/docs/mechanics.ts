import type { DocPage } from './types'

export const mechanics: DocPage[] = [
  {
    slug: 'bonding-curve',
    title: 'Bonding curve',
    group: 'Mechanics',
    summary: 'The constant-product curve that prices every token before graduation.',
    blocks: [
      {
        t: 'p',
        text: 'Each token has its own constant-product curve, the same x * y = k rule used by Uniswap. The curve holds **virtual** reserves of QMS (x) and tokens (y). They are bookkeeping numbers: buying adds QMS to x and removes tokens from y, so the price rises with every purchase and falls with every sale.',
      },
      { t: 'h2', text: 'Parameters' },
      {
        t: 'table',
        head: ['Parameter', 'Value'],
        rows: [
          ['Total supply', '1,000,000,000 tokens, 18 decimals, fixed'],
          ['Sold on the curve', '800,000,000 tokens'],
          ['Reserved for DEX liquidity', '200,000,000 tokens'],
          ['Initial virtual tokens', '1,066,666,666.67'],
          ['Initial virtual QMS', 'graduation target / 3 ({target} QMS / 3 for a new token)'],
          ['Graduation target', '{target} QMS raised on the curve (set per token when it is created)'],
        ],
      },
      { t: 'h2', text: 'Price' },
      {
        t: 'p',
        text: 'The price of one token is virtual QMS divided by virtual tokens. Market cap is that price times 1,000,000,000. The graduation target sets the whole scale: a token always starts at 5/16 of its target and graduates at 5 times its target, a 16x rise from the first buy to graduation.',
      },
      {
        t: 'table',
        head: ['Moment', 'Market cap', 'With a target of {target} QMS'],
        rows: [
          ['Start', 'target x 0.3125', 'about {startCap} QMS'],
          ['Graduation', 'target x 5', 'about {gradCap} QMS'],
        ],
      },
      { t: 'h2', text: 'Buying' },
      {
        t: 'p',
        text: 'The fee is taken from the QMS you send. The rest, `net`, goes into the curve: the new virtual QMS is x + net, the new virtual tokens are k / (x + net) rounded up, and you receive the difference. Rounding always favours the curve, so nobody can gain by splitting a trade into many small ones.',
      },
      { t: 'h2', text: 'Selling' },
      {
        t: 'p',
        text: 'Selling is the mirror image. The curve takes your tokens, works out how much QMS it must give back so that x * y stays constant, and keeps the fee out of that amount. You can only sell as many tokens as have been bought on the curve, and the curve always holds enough QMS to pay.',
      },
      { t: 'h2', text: 'Quotes' },
      {
        t: 'p',
        text: 'The quote in the swap box comes from the contract itself, so what you see is what the transaction will do at the current block. Because the fee falls every second in the first minute, a quote only ever improves while you wait.',
      },
    ],
  },
  {
    slug: 'fees',
    title: 'Fees',
    group: 'Mechanics',
    summary: 'The anti-sniper schedule, the 70/30 split and what happens when a payment fails.',
    blocks: [
      { t: 'h2', text: 'Trading fee on the curve' },
      {
        t: 'p',
        text: 'Every buy and sell on the curve pays a fee that depends on the age of the token. It starts at **10.00%** the second the token is created and falls **0.15% every second** until it reaches **1.00%** after 60 seconds. It then stays at 1.00% for as long as the curve is open. The schedule is fixed in the contract and the owner cannot change it.',
      },
      {
        t: 'table',
        head: ['Seconds since creation', 'Fee'],
        rows: [
          ['0', '10.00%'],
          ['15', '7.75%'],
          ['30', '5.50%'],
          ['45', '3.25%'],
          ['60 and later', '1.00%'],
        ],
      },
      {
        t: 'p',
        text: 'The fee is a percentage of the gross QMS: of the QMS you send when you buy, and of the QMS the curve pays out when you sell. Selling in the first minute therefore costs more than selling later, which is the point of the anti-sniper design.',
      },
      { t: 'h2', text: 'Who receives it' },
      {
        t: 'table',
        head: ['Share', 'Recipient', 'How'],
        rows: [
          ['70%', 'The token creator', 'Sent to the creator wallet inside the trade transaction.'],
          ['30%', 'The platform fee wallet', 'Sent to the platform fee wallet inside the trade transaction.'],
        ],
      },
      {
        t: 'p',
        text: 'Example: buying with 10 QMS in the first second pays a fee of 1 QMS. 0.7 QMS goes to the creator, 0.3 QMS to the platform and 9 QMS enters the curve.',
      },
      { t: 'h2', text: 'Creation fee' },
      {
        t: 'p',
        text: 'Creating a token costs {fee} QMS, paid once to the platform fee wallet in the creation transaction. The contract owner can change this fee between 0 and 100 QMS. A change only affects tokens created afterwards.',
      },
      { t: 'h2', text: 'If a payment cannot be delivered' },
      {
        t: 'p',
        text: 'Fee payments use a limited amount of gas, so a wallet that rejects QMS (for example a contract with no receive function) can never block a trade. The trade still succeeds and the undelivered share is held by the launchpad until that wallet claims it with `claimCreatorFees` or `claimPlatformFees`. This is rare: ordinary wallets receive their fee inside every trade. The Profile page shows a claim box only when something is being held.',
      },
      { t: 'h2', text: 'Fees on the DEX' },
      {
        t: 'p',
        text: 'The launchpad fee applies only on the bonding curve. After graduation a swap on QWAP pays the pool fee of 0.3%, which stays in the pool for its liquidity providers. Because the LP tokens are locked, that fee deepens the pool permanently.',
      },
    ],
  },
  {
    slug: 'graduation',
    title: 'Graduation',
    group: 'Mechanics',
    summary: 'What happens when a curve fills up, and what protects it.',
    blocks: [
      { t: 'p', text: 'A token graduates when its curve has raised its graduation target or all 800,000,000 curve tokens have been sold. The target is fixed for each token when it is created, so a later change to the default never affects a token that already exists.' },
      { t: 'h2', text: 'What happens' },
      {
        t: 'ol',
        items: [
          'The buy that fills the curve is cut off at the target, and any excess QMS is refunded to the buyer in the same transaction.',
          'The curve closes. Buying and selling on it stop for good.',
          'The contract adds the QMS raised and the 200,000,000 reserved tokens (plus any tiny rounding remainder) to the DEX as liquidity. Because the QMS raised equals the target, the pool opens at exactly the price the curve ended on.',
          'The LP tokens are locked so that nobody, including the creator, the platform and the owner, can ever withdraw the liquidity.',
        ],
      },
      { t: 'h2', text: 'Automatic and manual' },
      {
        t: 'p',
        text: 'Graduation runs inside the final buy. A failure at the DEX can never revert the buyer: if it fails the buy still succeeds, the contract emits `GraduationFailed`, the curve stays closed and a **Graduate** button appears on the token page. Anyone can press it, and `graduate(token)` can be called by anyone, once the problem is gone.',
      },
      {
        t: 'p',
        text: 'The final buy must carry enough gas for graduation, so the contract refuses it early with `InsufficientGraduationGas` instead of silently skipping graduation. The app sets the gas for you.',
      },
      { t: 'h2', text: 'Protection against pool tampering' },
      {
        t: 'p',
        text: 'Anyone can create a pair on a standard DEX factory, and anyone can send WQMS to it. The launchpad prevents the harm that could do:',
      },
      {
        t: 'ul',
        items: [
          'Tokens cannot be sent into the pair address before graduation, so nobody can set a different price by adding their own liquidity first.',
          'On Launchpad V2, a WQMS donation to the pair is neutralised so the pool still opens at the final curve price. The one case it cannot undo is a donation of at least the whole raise, which can only make the opening price higher and costs the donor more than the raise.',
          'A pair that is already one-sided cannot block graduation: the contract mints the liquidity directly.',
        ],
      },
      {
        t: 'p',
        text: 'The two launchpads graduate differently. See [Launchpad V1 and V2](/docs/launchpad-versions).',
      },
    ],
  },
  {
    slug: 'launchpad-versions',
    title: 'Launchpad V1 and V2',
    group: 'Mechanics',
    summary: 'Why there are two launchpads, how they differ and which tokens can swap.',
    blocks: [
      {
        t: 'p',
        text: 'QMS PAD runs two launchpad contracts side by side. A contract cannot be changed once it is deployed, so V2 was added instead of editing V1. The curve, the fees and the token are identical. What differs is where graduation puts the liquidity.',
      },
      {
        t: 'table',
        head: ['', 'Launchpad V1', 'Launchpad V2'],
        rows: [
          ['Address', '{launchpad}', '{launchpadV2}'],
          ['Router it graduates into', 'The first QWAP router, which can only add liquidity', 'QMSRouterV2, a full UniswapV2-compatible router'],
          ['When the pair is created', 'Together with the token', 'At graduation, at an address worked out in advance and locked until then'],
          ['LP tokens', 'Sent to 0x...dEaD', 'Sent to a permanent vault ({lpVault}) that has no way to take tokens out'],
          ['Swaps after graduation', 'No. The legacy pool has no swap function', 'Yes, on QMSRouterV2'],
          ['Ownership transfer', 'Single step', 'Two steps (the new owner must accept)'],
        ],
      },
      { t: 'h2', text: 'What this means' },
      {
        t: 'ul',
        items: [
          '**New tokens** are created on Launchpad V2 whenever it is configured.',
          '**V1 tokens** keep trading on their curve. After graduation their liquidity sits in the legacy pool. The swap box shows **Graduated DEX Swap pending Router V2 upgrade**, and the API answers `409 token_graduated`, rather than letting you send a transaction that cannot work. V1 tokens are never routed to the new DEX.',
          '**V2 tokens** swap normally after graduation.',
        ],
      },
      {
        t: 'callout',
        text: 'The token page and the API tell you which launchpad created a token (`launchpadVersion` in `/api/tokens`).',
      },
    ],
  },
  {
    slug: 'trade-on-qwap',
    title: 'Trade on QWAP',
    group: 'Mechanics',
    summary: 'Swapping graduated tokens through the DEX pool.',
    blocks: [
      { t: 'p', text: 'QWAP is the QMS DEX, a UniswapV2-style set of contracts: pairs hold two tokens, a router swaps through them and a factory creates them. Every pair is a constant-product pool.' },
      { t: 'h2', text: 'Where to swap' },
      {
        t: 'p',
        text: 'Open a graduated token, or open **QWAP** in the header: the **Swap** page is one box with **Sell** on top and **Receive** below. Pick any token on either side from the **Select token** list (search by name, ticker or address), press the arrows to switch sides, and use 25%, 50%, 75% or MAX to fill the amount. Launchpad tokens, QMS, USDC, USDT, WETH and WBTC all work in the same box, including launchpad token to launchpad token. Pairs that need two steps are signed one at a time; see [Multi-asset trading](/docs/multi-asset-trading).',
      },
      { t: 'h2', text: 'Buy and sell' },
      {
        t: 'ul',
        items: [
          '**Buy** sends QMS and receives tokens in one transaction.',
          '**Sell** first approves the router for the amount you sell, then swaps. The app sends both.',
          'The quote comes from the router for the current pool. The box shows the price impact, which includes the 0.3% pool fee, the minimum you receive after slippage and the pool reserves.',
          'A swap is valid for 20 minutes. If it is not included by then it reverts and costs only gas.',
        ],
      },
      { t: 'h2', text: 'Which tokens can swap' },
      {
        t: 'p',
        text: 'Swaps are offered for tokens that graduated through Launchpad V2. For a V1 token, or a pool the app has hidden, the box shows a disabled button and the reason. Hiding is a filter in this app only: anyone can still call the router and the pair directly on chain.',
      },
      { t: 'h2', text: 'Liquidity' },
      {
        t: 'p',
        text: 'The pool starts with the QMS raised on the curve and 200,000,000 tokens, and its LP tokens are locked. The pool can grow when traders pay the 0.3% fee, but its starting liquidity can never be removed.',
      },
    ],
  },
]
