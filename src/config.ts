/**
 * wagmi configuration for QMS Testnet 2 (chain 19480)
 */

import { http, createConfig } from 'wagmi'
import { injected } from 'wagmi/connectors'
import { registerChain } from './tracing'
import { qmsTestnet, QMS_RPC_URL } from './lib/chain'

registerChain(qmsTestnet.id, QMS_RPC_URL)

export const config = createConfig({
  chains: [qmsTestnet],
  connectors: [injected()],
  transports: {
    // JSON-RPC batching keeps the live token list to a handful of HTTP requests.
    [qmsTestnet.id]: http(QMS_RPC_URL, { batch: true }),
  },
  // Receipts and block-number watchers poll the `latest` block every 2s.
  pollingInterval: 2_000,
})
