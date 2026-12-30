import { encodeFunctionData, zeroAddress, type Address, type Hex, type PublicClient } from 'viem'
import { erc20Abi } from 'viem'
import {
  ASSETS,
  EXT_QWAP_FACTORY,
  EXT_QWAP_ROUTER,
  EXT_WQMS,
  MAX_HOPS,
  MIN_POOL_DEPTH_QMS,
  POOL_FEE_BPS,
  extFactoryAbi,
  extPairAbi,
  extRouterAbi,
  routeAddress,
  type Asset,
} from './qwap'

/** The read-only part of a viem client these helpers need (a wagmi public client satisfies it). */
export type Reader = Pick<PublicClient, 'readContract'>

export interface Pool {
  pair: Address
  token0: Address
  token1: Address
  reserve0: bigint
  reserve1: bigint
}

export interface RouteQuote {
  /** Token addresses along the route; native QMS is WQMS. */
  path: Address[]
  /** Readable route, for example ["USDC", "QMS"]. */
  symbols: string[]
  /** Router amounts: amounts[0] is the input, the last one the output. */
  amounts: bigint[]
  out: bigint
  hops: number
  /** Price impact excluding the pool fees, in percent. */
  priceImpactPct: number
  /** Total trading fee, in percent (0.3% per pool). */
  feePct: number
}

export interface TxLike {
  to: Address
  data: Hex
  value?: bigint
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Symbol shown for a route node. */
export function symbolOf(address: Address): string {
  if (same(address, EXT_WQMS)) return 'QMS'
  return ASSETS.find((asset) => asset.address && same(asset.address, address))?.symbol ?? 'TOKEN'
}

const decimalsOf = (address: Address): number => (same(address, EXT_WQMS) ? 18 : (ASSETS.find((asset) => asset.address && same(asset.address, address))?.decimals ?? 18))

/** Every route node: WQMS (native QMS) and the listed ERC-20 assets. */
export const routeNodes = (): Address[] => [EXT_WQMS, ...ASSETS.flatMap((asset) => (asset.address ? [asset.address] : []))]

/** Reads every pair among the route nodes straight from the external factory. Empty pairs are skipped. */
export async function loadPools(client: Reader): Promise<Pool[]> {
  const nodes = routeNodes()
  const combos: Array<[Address, Address]> = []
  for (let i = 0; i < nodes.length; i += 1) for (let j = i + 1; j < nodes.length; j += 1) combos.push([nodes[i], nodes[j]])
  const pools = await Promise.all(
    combos.map(async ([a, b]): Promise<Pool | undefined> => {
      const pair = await client.readContract({ address: EXT_QWAP_FACTORY, abi: extFactoryAbi, functionName: 'getPair', args: [a, b] }).catch(() => zeroAddress)
      if (pair === zeroAddress) return undefined
      const [token0, reserves] = await Promise.all([
        client.readContract({ address: pair, abi: extPairAbi, functionName: 'token0' }),
        client.readContract({ address: pair, abi: extPairAbi, functionName: 'getReserves' }),
      ])
      // The other side is the remaining token of the combination.
      return { pair, token0, token1: same(token0, a) ? b : a, reserve0: reserves[0], reserve1: reserves[1] }
    }),
  )
  return pools.filter((pool): pool is Pool => pool !== undefined && pool.reserve0 > 0n && pool.reserve1 > 0n)
}

/** QMS (wei) worth one whole unit of each node, derived only from the pools against WQMS. */
export function qmsPerWhole(pools: Pool[]): Map<string, bigint> {
  const prices = new Map<string, bigint>([[EXT_WQMS.toLowerCase(), 10n ** 18n]])
  for (const pool of pools) {
    const wqmsIsToken0 = same(pool.token0, EXT_WQMS)
    const wqmsIsToken1 = same(pool.token1, EXT_WQMS)
    if (!wqmsIsToken0 && !wqmsIsToken1) continue
    const node = wqmsIsToken0 ? pool.token1 : pool.token0
    const wqmsReserve = wqmsIsToken0 ? pool.reserve0 : pool.reserve1
    const nodeReserve = wqmsIsToken0 ? pool.reserve1 : pool.reserve0
    if (nodeReserve === 0n) continue
    prices.set(node.toLowerCase(), (wqmsReserve * 10n ** BigInt(decimalsOf(node))) / nodeReserve)
  }
  return prices
}

/** The smaller side of a pool, valued in QMS wei. Unknown prices make the pool unusable (depth 0). */
export function poolDepthQms(pool: Pool, prices: Map<string, bigint>): bigint {
  const side = (token: Address, reserve: bigint) => {
    const price = prices.get(token.toLowerCase())
    return price === undefined ? 0n : (reserve * price) / 10n ** BigInt(decimalsOf(token))
  }
  const a = side(pool.token0, pool.reserve0)
  const b = side(pool.token1, pool.reserve1)
  return a < b ? a : b
}

/** Pools with real liquidity only: a thin pool never takes part in a route. */
export function eligiblePools(pools: Pool[]): Pool[] {
  const prices = qmsPerWhole(pools)
  return pools.filter((pool) => poolDepthQms(pool, prices) >= MIN_POOL_DEPTH_QMS)
}

/** All simple paths from `from` to `to` that stay on eligible pools and use at most `maxHops` pools. */
export function findPaths(from: Address, to: Address, pools: Pool[], maxHops: number = MAX_HOPS): Address[][] {
  const results: Address[][] = []
  const neighbours = (node: Address) =>
    pools.flatMap((pool) => (same(pool.token0, node) ? [pool.token1] : same(pool.token1, node) ? [pool.token0] : []))
  const walk = (path: Address[]) => {
    const last = path[path.length - 1]
    if (same(last, to)) {
      results.push(path)
      return
    }
    if (path.length - 1 >= maxHops) return
    for (const next of neighbours(last)) if (!path.some((node) => same(node, next))) walk([...path, next])
  }
  walk([from])
  return results
}

const poolBetween = (pools: Pool[], a: Address, b: Address) =>
  pools.find((pool) => (same(pool.token0, a) && same(pool.token1, b)) || (same(pool.token1, a) && same(pool.token0, b)))

/** Price impact of the route against the pools' spot rates, excluding the 0.3% fee of each pool, in percent. */
export function priceImpact(path: Address[], amounts: bigint[], pools: Pool[]): number {
  let spot = 1
  for (let i = 0; i < path.length - 1; i += 1) {
    const pool = poolBetween(pools, path[i], path[i + 1])
    if (!pool) return 0
    const inIsToken0 = same(pool.token0, path[i])
    const reserveIn = Number(inIsToken0 ? pool.reserve0 : pool.reserve1)
    const reserveOut = Number(inIsToken0 ? pool.reserve1 : pool.reserve0)
    spot *= reserveOut / reserveIn
  }
  const input = Number(amounts[0] ?? 0n)
  const output = Number(amounts[amounts.length - 1] ?? 0n)
  if (input === 0 || spot === 0) return 0
  const feeFactor = 0.997 ** (path.length - 1)
  return Math.max(0, (1 - output / input / (spot * feeFactor)) * 100)
}

/**
 * Quotes every usable route from one asset to another with the router's own getAmountsOut and returns them best first.
 * `pools` must come from loadPools (the same snapshot is used for the impact estimate).
 */
export async function quoteRoutes(client: Reader, from: Asset, to: Asset, amountIn: bigint, pools: Pool[]): Promise<RouteQuote[]> {
  if (amountIn <= 0n) return []
  const usable = eligiblePools(pools)
  const paths = findPaths(routeAddress(from), routeAddress(to), usable)
  const quotes = await Promise.all(
    paths.map(async (path): Promise<RouteQuote | undefined> => {
      try {
        const amounts = await client.readContract({ address: EXT_QWAP_ROUTER, abi: extRouterAbi, functionName: 'getAmountsOut', args: [amountIn, path] })
        const out = amounts[amounts.length - 1] ?? 0n
        if (out === 0n) return undefined
        return {
          path,
          symbols: path.map(symbolOf),
          amounts: [...amounts],
          out,
          hops: path.length - 1,
          priceImpactPct: priceImpact(path, [...amounts], usable),
          feePct: (Number(POOL_FEE_BPS) * (path.length - 1)) / 100,
        }
      } catch {
        return undefined
      }
    }),
  )
  return quotes.filter((quote): quote is RouteQuote => quote !== undefined).sort((a, b) => (a.out === b.out ? a.hops - b.hops : a.out > b.out ? -1 : 1))
}


/** Minimum received after slippage, in basis points. */
export const minAfterSlippage = (amount: bigint, slippageBps: number): bigint => (amount * BigInt(10_000 - slippageBps)) / 10_000n

/** Unix deadline `seconds` from now. */
export const deadlineIn = (seconds: number): bigint => BigInt(Math.floor(Date.now() / 1000) + seconds)

/** Approves exactly `amount` (never unlimited). */
export function approveRequest(token: Address, spender: Address, amount: bigint): TxLike {
  return { to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, amount] }) }
}

/** Asset -> native QMS on QWAP (the route must end with WQMS). */
/** swapExactTokensForTokens for an asset-to-asset route (neither side is native QMS). */
export function swapTokensRequest(route: RouteQuote, to: Address, minOut: bigint, deadline: bigint): TxLike {
  return {
    to: EXT_QWAP_ROUTER,
    data: encodeFunctionData({ abi: extRouterAbi, functionName: 'swapExactTokensForTokens', args: [route.amounts[0] ?? 0n, minOut, route.path, to, deadline] }),
    value: 0n,
  }
}

export function swapToQmsRequest(route: RouteQuote, to: Address, minOut: bigint, deadline: bigint): TxLike {
  return {
    to: EXT_QWAP_ROUTER,
    data: encodeFunctionData({ abi: extRouterAbi, functionName: 'swapExactTokensForETH', args: [route.amounts[0] ?? 0n, minOut, route.path, to, deadline] }),
  }
}

/** Native QMS -> asset on QWAP (the route must start with WQMS). The input amount is sent as the transaction value. */
export function swapFromQmsRequest(route: RouteQuote, to: Address, minOut: bigint, deadline: bigint): TxLike {
  return {
    to: EXT_QWAP_ROUTER,
    data: encodeFunctionData({ abi: extRouterAbi, functionName: 'swapExactETHForTokens', args: [minOut, route.path, to, deadline] }),
    value: route.amounts[0] ?? 0n,
  }
}

/** Reads a wallet's allowance for the external router. */
export async function routerAllowance(client: Reader, token: Address, owner: Address): Promise<bigint> {
  return client.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [owner, EXT_QWAP_ROUTER] })
}
