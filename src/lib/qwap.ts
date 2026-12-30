import { isAddress, parseAbi, type Address } from 'viem'

/**
 * The EXTERNAL QWAP DEX (testnet.qwap.xyz) and the assets it lists. These contracts belong to QWAP, not to QMS PAD:
 * they are separate from the launchpad's own router, factory and WQMS (see `lib/chain.ts`, `lib/dexV2Abi.ts`).
 *
 * The router is a UniswapV2 Router02 fork whose wrapped-native getter is `WQMS()` (there is no `WETH()`); the
 * native-currency swaps keep the Router02 names `swapExactETHForTokens` / `swapExactTokensForETH`.
 * Every address can be overridden with NEXT_PUBLIC_EXT_QWAP_* variables.
 */
const env = import.meta.env as Record<string, string | undefined>

function fromEnv(value: string | undefined, fallback: Address): Address {
  const candidate = value?.trim()
  return candidate && isAddress(candidate) ? candidate : fallback
}

export const EXT_QWAP_ROUTER = fromEnv(env.NEXT_PUBLIC_EXT_QWAP_ROUTER_ADDRESS, '0x59Ca63b6C1e0B42377edB27d93AA9c1a211f1cb1')
export const EXT_QWAP_FACTORY = fromEnv(env.NEXT_PUBLIC_EXT_QWAP_FACTORY_ADDRESS, '0x2654735749D263ae355565a448d75c7D4184646b')
/** QWAP's wrapped QMS (18 decimals). Not the launchpad's own WQMS. */
export const EXT_WQMS = fromEnv(env.NEXT_PUBLIC_EXT_QWAP_WQMS_ADDRESS, '0x9AA510295aC664A3d5A3182a3eFe959DE2B12c34')

export type AssetSymbol = 'QMS' | 'USDC' | 'USDT' | 'WETH' | 'WBTC'

export interface Asset {
  symbol: AssetSymbol
  name: string
  decimals: number
  /** Undefined for native QMS, which routes through WQMS. */
  address?: Address
}

export const ASSETS: readonly Asset[] = [
  { symbol: 'QMS', name: 'QMS', decimals: 18 },
  { symbol: 'USDC', name: 'USD Coin', decimals: 6, address: fromEnv(env.NEXT_PUBLIC_EXT_QWAP_USDC_ADDRESS, '0xDd4D61DF875cc613E1372c78827a5F4C2741bf11') },
  { symbol: 'USDT', name: 'Tether USD', decimals: 6, address: fromEnv(env.NEXT_PUBLIC_EXT_QWAP_USDT_ADDRESS, '0x5D1386fC130143F92511bC2D18124D3E414ed429') },
  { symbol: 'WETH', name: 'Wrapped Ether', decimals: 18, address: fromEnv(env.NEXT_PUBLIC_EXT_QWAP_WETH_ADDRESS, '0x43D7c8434A5290a32C8725224870ad6f85132a31') },
  { symbol: 'WBTC', name: 'Wrapped Bitcoin', decimals: 8, address: fromEnv(env.NEXT_PUBLIC_EXT_QWAP_WBTC_ADDRESS, '0x5eBfE302200a5b22E182a5C0D10444Fe44b2A678') },
]

export const getAsset = (symbol: AssetSymbol): Asset => ASSETS.find((asset) => asset.symbol === symbol) ?? ASSETS[0]

/** The address a route uses for an asset: native QMS is WQMS inside the pools. */
export const routeAddress = (asset: Asset): Address => asset.address ?? EXT_WQMS

export const extRouterAbi = parseAbi([
  'function factory() view returns (address)',
  'function WQMS() view returns (address)',
  'function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)',
  'function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)',
  'function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',
  'function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)',
])

export const extFactoryAbi = parseAbi(['function getPair(address tokenA, address tokenB) view returns (address pair)'])

export const extPairAbi = parseAbi([
  'function token0() view returns (address)',
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
])

/** QWAP pairs charge the Uniswap V2 fee: 0.3% per hop. */
export const POOL_FEE_BPS = 30n

/** Pools shallower than this (in QMS) are never used for a route: their price is meaningless. */
export const MIN_POOL_DEPTH_QMS = 1_000n * 10n ** 18n

/** Longest route considered, counted in pools. */
export const MAX_HOPS = 3
