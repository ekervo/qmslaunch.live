import type { DocPage } from './types'

export const mechanics: DocPage[] = [
  {
    slug: 'bonding-curve',
    title: 'Bonding curve',
    group: 'Mechanics',
    summary: 'The constant-product curve that prices every token.',
    blocks: [
      { t: 'p', text: 'Every token has its own bonding curve. The curve is a smart contract that is always ready to buy and sell, so there is no order book and nobody has to provide liquidity before trading starts.' },
      { t: 'h2', text: 'The formula' },
      { t: 'p', text: 'The curve keeps two virtual reserves, **x** (QMS) and **y** (tokens), and holds their product constant: `x * y = k`. A buy adds QMS to x and removes tokens from y. A sell does the opposite. Rounding always favours the curve, so a round trip can never earn more than it costs.' },
      {
        t: 'table',
        head: ['Parameter', 'Value'],
        rows: [
          ['Initial virtual tokens (y)', '1,066,666,666.666666666666666667'],
          ['Initial virtual QMS (x)', 'graduation target / 3, fixed per token'],
          ['k', 'initial virtual QMS x initial virtual tokens'],
          ['Tokens sold on the curve', '800,000,000'],
          ['Reserved for liquidity', '200,000,000'],
        ],
      },
      { t: 'h2', text: 'Why the target and the reserves line up' },
      {
        t: 'p',
        text: 'Selling 800M tokens takes y from 1,066.67M to 266.67M. With x starting at one third of the target, x ends at four thirds of the target. The QMS actually collected is x minus its starting value, which is exactly the graduation target. So whatever target a token was created with, selling out the curve raises that amount.',
      },
      { t: 'h2', text: 'Price and market cap' },
      {
        t: 'ul',
        items: [
          'Price is virtual QMS divided by virtual tokens, in QMS per token.',
          'Market cap is price multiplied by the 1,000,000,000 supply.',
          'A new token starts at about 0.3125 x target QMS market cap and graduates at about 5 x target QMS.',
        ],
      },
      { t: 'callout', text: 'With a graduation target of {target} QMS, a new token starts at about {startCap} QMS market cap and graduates at about {gradCap} QMS.' },
    ],
  },
  {
    slug: 'fees',
    title: 'Fees',
    group: 'Mechanics',
    summary: 'The anti-sniper fee schedule and how every fee is split.',
    blocks: [
      { t: 'p', text: 'Every buy and sell on the curve pays one trading fee. The fee depends only on how long ago the token was created, and it is paid inside the same transaction as the trade.' },
      { t: 'h2', text: 'Fee schedule' },
      { t: 'p', text: 'The fee starts at **10.00%** at the moment of launch and falls **0.15% every second** until it reaches **1.00%** after 60 seconds. It then stays at 1.00% for as long as the token trades on the curve.' },
      {
        t: 'table',
        head: ['Seconds since launch', 'Fee'],
        rows: [
          ['0', '10.00%'],
          ['15', '7.75%'],
          ['30', '5.50%'],
          ['45', '3.25%'],
          ['60 and later', '1.00%'],
        ],
      },
      { t: 'p', text: 'The formula is `fee = 1000 - 15 x seconds` in basis points for the first 60 seconds, and 100 basis points after that. The high early fee makes sniping a launch unprofitable, because bots that buy in the first seconds pay most of it to the creator.' },
      { t: 'h2', text: 'What the fee is charged on' },
      {
        t: 'ul',
        items: [
          '**Buy:** the fee is taken from the QMS you send. The rest goes into the curve.',
          '**Sell:** the fee is taken from the QMS the curve would pay you. You receive the remainder.',
          'The fee never lowers the curve reserves. It is paid out, not kept in the curve.',
        ],
      },
      { t: 'h2', text: 'How the fee is split' },
      {
        t: 'table',
        head: ['Recipient', 'Share', 'When it is paid'],
        rows: [
          ['Token creator', '70%', 'Immediately, in the trade transaction'],
          ['Platform', '30%', 'Immediately, in the trade transaction'],
        ],
      },
      { t: 'p', text: 'See [Creator earnings](/docs/creator-earnings) for what happens when a wallet cannot receive a payment.' },
      { t: 'h2', text: 'Creation fee' },
      { t: 'p', text: 'Creating a token costs a one-time fee of {fee} QMS. It is sent to the platform at once and is not part of any curve. The owner can change it for future launches, and it is always shown before you confirm.' },
      { t: 'h2', text: 'Example' },
      { t: 'p', text: 'A buy of 100 QMS after the first minute pays a fee of 1.00 QMS: 0.70 QMS to the creator and 0.30 QMS to the platform. The other 99.00 QMS goes into the curve. The same buy at second 0 pays 10.00 QMS in fees: 7.00 QMS to the creator and 3.00 QMS to the platform.' },
      { t: 'callout', text: 'The [fee calculator on the About page](/about) applies this formula to any trade size and second you choose.' },
    ],
  },
  {
    slug: 'graduation',
    title: 'Graduation',
    group: 'Mechanics',
    summary: 'What happens when a curve is full, and who can finish it.',
    blocks: [
      { t: 'p', text: 'Graduation moves a token from its bonding curve to the QWAP DEX. It is automatic, needs no permission and cannot be undone.' },
      { t: 'h2', text: 'When a token graduates' },
      { t: 'p', text: 'A curve is full when it has raised its **graduation target**, or when all 800,000,000 curve tokens are sold. The target is stored per token at creation, so a later change to the launch settings does not move the goalposts for existing tokens.' },
      { t: 'h2', text: 'Capped buys and refunds' },
      { t: 'p', text: 'A buy that would overshoot the target is capped at exactly the amount that fills the curve. The unused QMS is refunded to the buyer in the same transaction.' },
      { t: 'h2', text: 'What the contract does' },
      {
        t: 'ol',
        items: [
          'Marks the token as graduated and closes the curve.',
          'Unlocks transfers into the token\'s liquidity pair.',
          'Adds the QMS raised and 200,000,000 reserved tokens (plus any tiny unsold remainder) to the QWAP router as liquidity.',
          'Sends the LP tokens to `0x000000000000000000000000000000000000dEaD`, which burns them.',
          'Records the graduation block and emits the `Graduated` event.',
        ],
      },
      { t: 'p', text: 'Because the LP tokens are burned, neither the creator nor the platform can ever withdraw the liquidity.' },
      { t: 'h2', text: 'The final buy and the manual fallback' },
      { t: 'p', text: 'The buy that fills the curve also triggers graduation. If the router call fails for any reason, the buyer\'s purchase still succeeds and a `GraduationFailed` event is emitted. The curve then stays closed and a **Graduate to Router** button appears on the token page. Anyone can press it, and it works as soon as the router is able to accept the liquidity.' },
      { t: 'callout', text: 'The transaction that fills a curve needs enough gas to finish graduation. The app sets this for you. If you send your own transaction, give it at least 1,500,000 gas.', tone: 'warn' },
      { t: 'h2', text: 'Pool protection' },
      {
        t: 'ul',
        items: [
          'Each token\'s QWAP pair is created with the token and locked: tokens cannot be sent to the pair before graduation. Nobody can pre-seed the pool at a distorted price.',
          'If someone sends wrapped QMS to the pair before graduation, the contract detects the one-sided reserves and adds the liquidity directly to the pair instead of failing. The extra wrapped QMS simply becomes part of the pool.',
        ],
      },
    ],
  },
  {
    slug: 'trade-on-qwap',
    title: 'Trade on QWAP',
    group: 'Mechanics',
    summary: 'Swapping graduated tokens through the QWAP router.',
    blocks: [
      { t: 'p', text: 'After graduation, a token trades on its QWAP pool. The [QWAP page](/qwap) lists every token launched here, and lets you pick one and swap without leaving the app.' },
      { t: 'h2', text: 'How a swap works' },
      {
        t: 'ul',
        items: [
          '**Buy:** you send QMS and receive the token through the router. The quote comes from the pool reserves.',
          '**Sell:** you approve the router for the amount, then swap tokens back to QMS.',
          'Slippage applies the same way as on the curve. The swap reverts if you would receive less than the minimum.',
          'Swaps expire 20 minutes after you send them.',
        ],
      },
      { t: 'h2', text: 'Pool details' },
      { t: 'p', text: 'The swap box shows the pair address and the liquidity in the pool. The pool starts with the QMS raised on the curve and 200,000,000 tokens. The LP tokens are burned, so this starting liquidity stays in the pool permanently.' },
      { t: 'h2', text: 'Trading fees on QWAP' },
      { t: 'p', text: 'The launchpad trading fee applies only on the bonding curve. Trades on QWAP pay the fee set by the QWAP router and pool, which is not controlled by the launchpad.' },
      { t: 'callout', text: 'The router address the launchpad uses is {router}. It is fixed when the launchpad is deployed.' },
    ],
  },
]
