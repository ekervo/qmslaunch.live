import { defineChain, type Address, isAddress } from 'viem'

/** QMS Testnet 2: chain parameters supplied by the QMS docs. */
export const QMS_CHAIN_ID = 19480
export const QMS_RPC_URL = 'https://rpc.testnet.qms.finance'
export const QMS_EXPLORER_URL = 'https://testnet.qmsscan.io'
export const QMS_FAUCET_URL = 'https://faucet.testnet.qms.finance'

export const qmsTestnet = defineChain({
  id: QMS_CHAIN_ID,
  name: 'QMS Testnet 2',
  nativeCurrency: { name: 'QMS', symbol: 'QMS', decimals: 18 },
  rpcUrls: { default: { http: [QMS_RPC_URL] } },
  blockExplorers: { default: { name: 'QMSScan', url: QMS_EXPLORER_URL } },
  testnet: true,
})

function readAddress(value: string | undefined): Address | undefined {
  const trimmed = value?.trim()
  return trimmed && isAddress(trimmed) ? trimmed : undefined
}

const env = import.meta.env as Record<string, string | undefined>

/** Deployed QMSLaunchpad address (NEXT_PUBLIC_LAUNCHPAD_ADDRESS or VITE_LAUNCHPAD_ADDRESS). */
export const LAUNCHPAD_ADDRESS = readAddress(env.NEXT_PUBLIC_LAUNCHPAD_ADDRESS ?? env.VITE_LAUNCHPAD_ADDRESS)

/** QWAP UniswapV2-compatible router the launchpad graduates into. */
/** Optional QMSProfiles registry (NEXT_PUBLIC_PROFILES_ADDRESS). Without it, profile names stay in this browser. */
export const PROFILES_ADDRESS = readAddress(env.NEXT_PUBLIC_PROFILES_ADDRESS ?? env.VITE_PROFILES_ADDRESS)
export const QWAP_ROUTER_ADDRESS = readAddress(env.NEXT_PUBLIC_QWAP_ROUTER_ADDRESS ?? env.VITE_QWAP_ROUTER_ADDRESS)

export const explorerTx = (hash: string) => `${QMS_EXPLORER_URL}/tx/${hash}`
export const explorerAddress = (address: string) => `${QMS_EXPLORER_URL}/address/${address}`
export const explorerToken = (address: string) => `${QMS_EXPLORER_URL}/token/${address}`

/** Launchpad constants mirrored from the contract, used for display only.
 *  The creation fee and graduation target are owner-updatable, so they are read from the contract. */
/** LP tokens are sent here at graduation, which burns them. */
export const DEAD_ADDRESS = '0x000000000000000000000000000000000000dEaD'
export const START_FEE_BPS = 1000
export const END_FEE_BPS = 100
export const FEE_DECAY_BPS_PER_SEC = 15
export const FEE_DECAY_SECONDS = 60
