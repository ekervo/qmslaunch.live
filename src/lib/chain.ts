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

/**
 * Launchpad V2 (NEXT_PUBLIC_LAUNCHPAD_V2_ADDRESS): creates the DEX pair only at graduation and locks the LP in a
 * vault. Optional. V1 above is immutable and keeps working unchanged.
 */
export const LAUNCHPAD_V2_ADDRESS = readAddress(env.NEXT_PUBLIC_LAUNCHPAD_V2_ADDRESS ?? env.VITE_LAUNCHPAD_V2_ADDRESS)

/** Every configured launchpad, newest version first. */
export const LAUNCHPADS: ReadonlyArray<{ address: Address; version: 1 | 2 }> = [
  ...(LAUNCHPAD_V2_ADDRESS ? [{ address: LAUNCHPAD_V2_ADDRESS, version: 2 as const }] : []),
  ...(LAUNCHPAD_ADDRESS ? [{ address: LAUNCHPAD_ADDRESS, version: 1 as const }] : []),
]
export const LAUNCHPAD_ADDRESSES: Address[] = LAUNCHPADS.map((entry) => entry.address)
/** Where new tokens are created: V2 when configured, otherwise V1. */
export const PRIMARY_LAUNCHPAD: Address | undefined = LAUNCHPADS[0]?.address
export const isLaunchpad = (address: string): boolean => LAUNCHPAD_ADDRESSES.some((entry) => entry.toLowerCase() === address.toLowerCase())

/** QWAP UniswapV2-compatible router the launchpad graduates into. */
/** Optional QMSProfiles registry (NEXT_PUBLIC_PROFILES_ADDRESS). Without it, profile names stay in this browser. */
/** Optional vault shown as the V2 LP recipient (NEXT_PUBLIC_LP_VAULT_ADDRESS, printed by the V2 deploy script). */
export const LP_VAULT_ADDRESS = readAddress(env.NEXT_PUBLIC_LP_VAULT_ADDRESS ?? env.VITE_LP_VAULT_ADDRESS)
export const PROFILES_ADDRESS = readAddress(env.NEXT_PUBLIC_PROFILES_ADDRESS ?? env.VITE_PROFILES_ADDRESS)
export const QWAP_ROUTER_ADDRESS = readAddress(env.NEXT_PUBLIC_QWAP_ROUTER_ADDRESS ?? env.VITE_QWAP_ROUTER_ADDRESS)
/** QMSFactoryV2 (pair factory) and WQMS (wrapped QMS). Shown in the docs; the defaults are the Testnet 2 deployments. */
export const QMS_FACTORY_V2_ADDRESS =
  readAddress(env.NEXT_PUBLIC_QMS_FACTORY_V2_ADDRESS ?? env.VITE_QMS_FACTORY_V2_ADDRESS) ?? ('0x2375571576f09fA842483D5026E8A44779B8171d')
export const WQMS_ADDRESS =
  readAddress(env.NEXT_PUBLIC_WQMS_ADDRESS ?? env.VITE_WQMS_ADDRESS) ?? ('0x60341e7303606Ed0E5B94a95B56a2150d2314432')

/**
 * The new UniswapV2-compatible DEX (QMSRouterV2 + QMSFactoryV2 from contracts/, deployed with `bun run deploy:dex`).
 * Optional: without them, graduated tokens show the "pending Router V2 upgrade" notice instead of a swap form.
 */
export const DEX_ROUTER_V2_ADDRESS = readAddress(env.NEXT_PUBLIC_DEX_ROUTER_V2_ADDRESS ?? env.VITE_DEX_ROUTER_V2_ADDRESS)
export const DEX_FACTORY_V2_ADDRESS = readAddress(env.NEXT_PUBLIC_DEX_FACTORY_V2_ADDRESS ?? env.VITE_DEX_FACTORY_V2_ADDRESS)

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
