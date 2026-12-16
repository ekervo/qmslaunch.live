import type { DocPage } from './types'

export const creators: DocPage[] = [
  {
    slug: 'token-details',
    title: 'Token details',
    group: 'For creators',
    summary: 'How descriptions, links and logos are stored and shown.',
    blocks: [
      { t: 'p', text: 'A creator can attach a description, an X, Telegram and website link, and a logo to a token. These details are saved in the launch transaction, so they live onchain and need no server.' },
      { t: 'h2', text: 'How it is stored' },
      {
        t: 'ul',
        items: [
          'The create form packs the details into a small JSON text and calls `createTokenWithMetadata`.',
          'The contract emits it in a `TokenMetadata` event right after `TokenCreated`. It is never kept in contract storage.',
          'The text is limited to 16,384 bytes. The logo is resized to 128 px so it fits comfortably.',
          'If you leave every optional field empty, the plain `createToken` function is used and no details are saved.',
        ],
      },
      { t: 'h2', text: 'How it is shown' },
      { t: 'p', text: 'The token page finds the event in the exact block the token was created in and checks that it was emitted for that token by its creator. Everything is validated again before display: only http and https links are shown, only PNG, JPEG and WEBP logos are accepted, and text is shown as plain text.' },
      { t: 'callout', text: 'Details cannot be edited after launch, because they are part of a past transaction. Name and ticker are also permanent.' },
    ],
  },
  {
    slug: 'creator-earnings',
    title: 'Creator earnings',
    group: 'For creators',
    summary: '70% of every trading fee, and how to claim a payment that did not arrive.',
    blocks: [
      { t: 'p', text: 'The creator of a token earns **70% of every trading fee** on its bonding curve, from the first trade until the token graduates. The share is paid in QMS to the creator wallet inside each buy and sell transaction, so there is nothing to claim in the normal case.' },
      { t: 'h2', text: 'Where the money comes from' },
      { t: 'p', text: 'The early fee is the largest: 10% at launch falling to 1% after a minute. Most creator income comes from the busiest minutes, and from long-running volume at 1%.' },
      { t: 'h2', text: 'When a payment cannot be delivered' },
      { t: 'p', text: 'Payments to the creator use a limited amount of gas, so a creator wallet that rejects QMS (for example a contract with no receive function) can never block trading. If a payment fails, the amount is kept for the creator in the launchpad and a **Claim** button appears in the header for that wallet.' },
      {
        t: 'ol',
        items: [
          'Connect the creator wallet.',
          'Press **Claim** in the header. The button shows the amount waiting.',
          'Confirm the transaction. The amount is sent to your wallet.',
        ],
      },
      { t: 'p', text: 'The same thing is available on the contract as `claimCreatorFees(recipient)`, which lets you choose a different receiving address.' },
      { t: 'h2', text: 'Platform share' },
      { t: 'p', text: 'The platform share is handled the same way. If the platform wallet cannot receive a payment, trades still succeed and the amount is kept for the platform, which claims it with `claimPlatformFees(recipient)`. Only the platform fee recipient can call it.' },
      { t: 'h2', text: 'What creators cannot do' },
      {
        t: 'ul',
        items: [
          'Withdraw or move the liquidity. LP tokens are burned at graduation.',
          'Change the curve, the fee schedule or the supply after launch.',
          'Take QMS from the curve. Curve funds only move through buys, sells and graduation.',
        ],
      },
    ],
  },
]
