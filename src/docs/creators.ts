import type { DocPage } from './types'

export const creators: DocPage[] = [
  {
    slug: 'token-details',
    title: 'Token details',
    group: 'For creators',
    summary: 'The description, links and logo of a token, and how visitors see them.',
    blocks: [
      {
        t: 'p',
        text: 'A token page shows what the creator wrote at launch: a logo, a description and up to three links. They appear on Explore, on the token page and in the trending cards.',
      },
      { t: 'h2', text: 'Where it is stored' },
      {
        t: 'p',
        text: 'The details are written once into a log of the creation transaction. They are not kept in contract storage, so they cost very little to store. The app finds the log from the block in which the token was created and checks that it was written by the token creator, so nobody else can attach details to your token.',
      },
      { t: 'h2', text: 'Limits' },
      {
        t: 'table',
        head: ['Detail', 'Limit'],
        rows: [
          ['Logo', 'Resized to 128 px; PNG, JPEG, WEBP or GIF up to 2 MB before resizing'],
          ['Description', '256 characters'],
          ['X, Telegram, website', 'Each an http or https link (an @handle or t.me path is expanded for you)'],
          ['Total size in the transaction', '16,384 bytes. A normal logo is a few kilobytes.'],
        ],
      },
      {
        t: 'callout',
        text: 'The details and the name cannot be changed after launch. Check the preview on the Create page before you press Launch.',
        tone: 'warn',
      },
      { t: 'h2', text: 'The trust summary' },
      {
        t: 'p',
        text: 'The token page also computes a few signals from public data: how much of the supply the creator holds, how much of the volume came from the creator, whether the creator has sold, how large the biggest other holder is and how many tokens the creator has launched. They are information, not a guarantee. A high number is a reason to look closer, not proof of anything.',
      },
    ],
  },
  {
    slug: 'creator-earnings',
    title: 'Creator earnings',
    group: 'For creators',
    summary: 'You earn 70% of every trading fee, paid to your wallet in each trade.',
    blocks: [
      {
        t: 'p',
        text: 'The creator of a token earns **70% of every trading fee** on its bonding curve, from the first trade until the token graduates. The other 30% goes to the platform. See [Fees](/docs/fees) for the schedule.',
      },
      { t: 'h2', text: 'You do not need to claim' },
      {
        t: 'p',
        text: 'Your share is sent to your wallet inside the same transaction as each buy and sell, so your balance rises as the token trades. There is nothing to withdraw and nothing waits in the contract.',
      },
      { t: 'h2', text: 'Check what you earned' },
      {
        t: 'p',
        text: 'Open **Profile**. The **Earned so far** box adds up the creator share of every trade on every token you created, across both launchpads. It is read from the trade logs, so it matches what your wallet received.',
      },
      {
        t: 'callout',
        text: 'If you trade your own token, your wallet pays the fee and receives 70% of it back in the same transaction. Your balance then moves only by the rest. That is why a creator who trades their own token does not see a separate payment arrive.',
      },
      { t: 'h2', text: 'The one case that needs a claim' },
      {
        t: 'p',
        text: 'Payments use a limited amount of gas. If the creator wallet is a contract that rejects QMS or needs more gas than that, the trade still succeeds and the share is held by the launchpad. When that happens a claim box appears on your Profile with the amount and a **Claim** button, which pays it to your wallet. On the contract it is `claimCreatorFees(recipient)`, which also lets you choose another receiving address. For an ordinary wallet nothing is ever held.',
      },
      { t: 'h2', text: 'What a creator cannot do' },
      {
        t: 'ul',
        items: [
          'Take tokens or QMS from the curve. The contract only moves funds on trades and graduation.',
          'Withdraw the liquidity. The LP tokens are locked for good at graduation.',
          'Change the fees, the supply or the name of the token.',
          'Pause trading.',
        ],
      },
    ],
  },
]
