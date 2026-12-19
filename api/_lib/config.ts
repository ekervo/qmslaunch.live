import { createPublicClient, defineChain, getAddress, http, isAddress, type Address } from 'viem'

/**
 * Shared server-side configuration for the Vercel functions in /api.
 * Addresses come from the same environment variables as the frontend; the defaults are the contracts
 * deployed on QMS Testnet 2, so the API also works on a deployment where only secrets are configured.
 */
const env = process.env

function address(value: string | undefined, fallback: Address): Address {
  const candidate = value?.trim()
  return candidate && isAddress(candidate) ? getAddress(candidate) : fallback
}

export const CHAIN_ID = 19480
export const RPC_URL = env.QMS_RPC_URL?.trim() || 'https://rpc.testnet.qms.finance'
export const EXPLORER_URL = 'https://testnet.qmsscan.io'

export const LAUNCHPAD_ADDRESS = address(
  env.NEXT_PUBLIC_LAUNCHPAD_ADDRESS ?? env.VITE_LAUNCHPAD_ADDRESS,
  '0x4053F9f5f94e0F5925Acc6B025c7C0193948a3E9',
)
export const ROUTER_ADDRESS = address(
  env.NEXT_PUBLIC_QWAP_ROUTER_ADDRESS ?? env.VITE_QWAP_ROUTER_ADDRESS,
  '0xa0c48202614faB1F868Da14f852fDa380dedbbE3',
)
export const FACTORY_ADDRESS = address(
  env.NEXT_PUBLIC_QMS_FACTORY_V2_ADDRESS ?? env.VITE_QMS_FACTORY_V2_ADDRESS,
  '0x2375571576f09fA842483D5026E8A44779B8171d',
)
export const WQMS_ADDRESS = address(
  env.NEXT_PUBLIC_WQMS_ADDRESS ?? env.VITE_WQMS_ADDRESS,
  '0x60341e7303606Ed0E5B94a95B56a2150d2314432',
)

/**
 * The new UniswapV2-compatible DEX (contracts/QMSRouterV2.sol, QMSFactoryV2.sol, deployed with DeployDexV2).
 * Both are optional: when unset, the API treats every graduated token as sitting in the legacy pool.
 */
function optionalAddress(value: string | undefined): Address | undefined {
  const candidate = value?.trim()
  return candidate && isAddress(candidate) ? getAddress(candidate) : undefined
}
export const DEX_ROUTER_V2_ADDRESS = optionalAddress(env.NEXT_PUBLIC_DEX_ROUTER_V2_ADDRESS ?? env.VITE_DEX_ROUTER_V2_ADDRESS)
export const DEX_FACTORY_V2_ADDRESS = optionalAddress(env.NEXT_PUBLIC_DEX_FACTORY_V2_ADDRESS ?? env.VITE_DEX_FACTORY_V2_ADDRESS)

/**
 * Launchpad V2 (contracts/QMSLaunchpadV2.sol): creates the DEX pair only at graduation, with LP locked in a vault.
 * Optional. V1 (LAUNCHPAD_ADDRESS) is immutable and keeps working unchanged.
 */
export const LAUNCHPAD_V2_ADDRESS = optionalAddress(env.NEXT_PUBLIC_LAUNCHPAD_V2_ADDRESS ?? env.VITE_LAUNCHPAD_V2_ADDRESS)

/** Every launchpad the API reads, newest version first. */
export const LAUNCHPADS: ReadonlyArray<{ version: 1 | 2; address: Address }> = [
  ...(LAUNCHPAD_V2_ADDRESS ? [{ version: 2 as const, address: LAUNCHPAD_V2_ADDRESS }] : []),
  { version: 1 as const, address: LAUNCHPAD_ADDRESS },
]

export const qmsTestnet = defineChain({
  id: CHAIN_ID,
  name: 'QMS Testnet 2',
  nativeCurrency: { name: 'QMS', symbol: 'QMS', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
  blockExplorers: { default: { name: 'QMSScan', url: EXPLORER_URL } },
})

let client: ReturnType<typeof createClient> | undefined
function createClient() {
  return createPublicClient({ chain: qmsTestnet, transport: http(RPC_URL, { batch: true, retryCount: 2, timeout: 10_000 }) })
}

/** One shared read-only client per function instance. */
export function getClient() {
  client ??= createClient()
  return client
}

export const pairAbiLite = [
  { type: 'function', name: 'token0', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'token1', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  {
    type: 'function',
    name: 'getReserves',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint112' }, { type: 'uint112' }, { type: 'uint32' }],
  },
] as const

export const dexFactoryAbi = [
  { type: 'function', name: 'allPairs', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'allPairsLength', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  {
    type: 'function',
    name: 'getPair',
    stateMutability: 'view',
    inputs: [{ type: 'address' }, { type: 'address' }],
    outputs: [{ type: 'address' }],
  },
] as const

export const dexRouterAbi = [
  { type: 'function', name: 'factory', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'WETH', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  {
    type: 'function',
    name: 'getAmountsOut',
    stateMutability: 'view',
    inputs: [{ name: 'amountIn', type: 'uint256' }, { name: 'path', type: 'address[]' }],
    outputs: [{ type: 'uint256[]' }],
  },
  {
    type: 'function',
    name: 'swapExactETHForTokens',
    stateMutability: 'payable',
    inputs: [
      { name: 'amountOutMin', type: 'uint256' },
      { name: 'path', type: 'address[]' },
      { name: 'to', type: 'address' },
      { name: 'deadline', type: 'uint256' },
    ],
    outputs: [{ type: 'uint256[]' }],
  },
  {
    type: 'function',
    name: 'swapExactTokensForETH',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'amountIn', type: 'uint256' },
      { name: 'amountOutMin', type: 'uint256' },
      { name: 'path', type: 'address[]' },
      { name: 'to', type: 'address' },
      { name: 'deadline', type: 'uint256' },
    ],
    outputs: [{ type: 'uint256[]' }],
  },
] as const

export const factoryAbiLite = [
  { type: 'function', name: 'allPairs', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'address' }] },
  {
    type: 'function',
    name: 'getPair',
    stateMutability: 'view',
    inputs: [{ type: 'address' }, { type: 'address' }],
    outputs: [{ type: 'address' }],
  },
] as const
