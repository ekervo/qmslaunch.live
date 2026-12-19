import type { VercelRequest, VercelResponse } from '@vercel/node'
import { erc20Abi, formatEther, type Address } from 'viem'
import { CHAIN_ID, FACTORY_ADDRESS, dexFactoryAbi, factoryAbiLite, getClient, pairAbiLite } from './_lib/config.js'
import { isDexHidden } from './_lib/denylist.js'
import { dexStatus } from './_lib/dex.js'
import { handlePreflight, requireMethod, sendError, sendJson, setCache, setPublicCors } from './_lib/http.js'
import { readTokens } from './_lib/tokens.js'

type Source = 'legacy' | 'v2'

interface PairRef {
  pair: Address
  source: Source
  factory: Address
}

/** At most this many pairs of the new factory are inspected per request. */
const MAX_V2_PAIRS = 200

/**
 * GET /api/pairs   trading pairs from both factories (?limit=1..100 per factory, ?offset=0..)
 *   legacy: the first QMSFactoryV2 (no length getter; its pairs have no swap function) - swapSupported is always false
 *   v2:     the UniswapV2-compatible factory (NEXT_PUBLIC_DEX_FACTORY_V2_ADDRESS)
 *
 * swapSupported is true ONLY for a pool of a token that graduated through Launchpad V2, whose pair is the one that
 * launchpad created, and that holds liquidity. Pools on the denylist are omitted entirely (an application-level
 * filter: it hides them here and in the UI but cannot stop direct onchain calls).
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  setPublicCors(res, 'GET')
  if (handlePreflight(req, res)) return
  try {
    requireMethod(req, ['GET'])
    const client = getClient()
    const dex = await dexStatus()
    const wqms = dex.wqms
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? '50'), 10) || 50))
    const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0)

    // Legacy factory: read by index until the first empty slot.
    const legacySlots = await Promise.allSettled(
      Array.from({ length: limit }, (_, index) =>
        client.readContract({ address: FACTORY_ADDRESS, abi: factoryAbiLite, functionName: 'allPairs', args: [BigInt(offset + index)] }),
      ),
    )
    const refs: PairRef[] = []
    for (const slot of legacySlots) {
      if (slot.status !== 'fulfilled') break
      refs.push({ pair: slot.value, source: 'legacy', factory: FACTORY_ADDRESS })
    }

    // New factory: has allPairsLength. Hidden pools are removed before pagination so counts never reveal them.
    if (dex.factory) {
      const dexFactory = dex.factory
      const length = await client.readContract({ address: dexFactory, abi: dexFactoryAbi, functionName: 'allPairsLength' }).catch(() => 0n)
      const inspected = Math.min(Number(length), MAX_V2_PAIRS)
      const v2Pairs = await Promise.all(
        Array.from({ length: inspected }, (_, index) =>
          client.readContract({ address: dexFactory, abi: dexFactoryAbi, functionName: 'allPairs', args: [BigInt(index)] }),
        ),
      )
      for (const pair of v2Pairs) refs.push({ pair, source: 'v2', factory: dexFactory })
    }

    const [launches, details] = await Promise.all([
      readTokens().catch(() => []),
      Promise.all(
        refs.map(async (ref) => {
          const [token0, token1, reserves] = await Promise.all([
            client.readContract({ address: ref.pair, abi: pairAbiLite, functionName: 'token0' }),
            client.readContract({ address: ref.pair, abi: pairAbiLite, functionName: 'token1' }),
            client.readContract({ address: ref.pair, abi: pairAbiLite, functionName: 'getReserves' }),
          ])
          return { ...ref, token0, token1, reserve0: reserves[0], reserve1: reserves[1] }
        }),
      ),
    ])

    const visible = details.filter((entry) => !isDexHidden(entry.pair, entry.token0, entry.token1))
    const legacyVisible = visible.filter((entry) => entry.source === 'legacy')
    const v2Visible = visible.filter((entry) => entry.source === 'v2')
    const page = [...legacyVisible, ...v2Visible.slice(offset, offset + limit)]

    const symbols = new Map<string, string>([[wqms.toLowerCase(), 'WQMS']])
    const unknown = [...new Set(page.flatMap((entry) => [entry.token0, entry.token1]))].filter((token) => !symbols.has(token.toLowerCase()))
    await Promise.all(
      unknown.map(async (token) => {
        const symbol = await client.readContract({ address: token, abi: erc20Abi, functionName: 'symbol' }).catch(() => '?')
        symbols.set(token.toLowerCase(), symbol)
      }),
    )
    const launchByToken = new Map(launches.map((launch) => [launch.address.toLowerCase(), launch]))

    const pairs = page.map((entry) => {
      const wqmsIsToken0 = entry.token0.toLowerCase() === wqms.toLowerCase()
      const wqmsIsToken1 = entry.token1.toLowerCase() === wqms.toLowerCase()
      const qmsReserve = wqmsIsToken0 ? entry.reserve0 : wqmsIsToken1 ? entry.reserve1 : undefined
      const tokenReserve = wqmsIsToken0 ? entry.reserve1 : wqmsIsToken1 ? entry.reserve0 : undefined
      const other = wqmsIsToken0 ? entry.token1 : entry.token0
      const launch = launchByToken.get(other.toLowerCase())
      const priceQms = qmsReserve !== undefined && tokenReserve !== undefined && tokenReserve > 0n ? formatEther((qmsReserve * 10n ** 18n) / tokenReserve) : null
      const hasLiquidity = entry.reserve0 > 0n && entry.reserve1 > 0n

      let swapBlockedReason: string | null = null
      if (entry.source === 'legacy') swapBlockedReason = 'legacy_pool'
      else if (!launch || launch.launchpadVersion !== 2 || launch.pair.toLowerCase() !== entry.pair.toLowerCase()) swapBlockedReason = 'not_launchpad_v2'
      else if (!launch.graduated) swapBlockedReason = 'not_graduated'
      else if (!hasLiquidity) swapBlockedReason = 'no_liquidity'

      return {
        pair: entry.pair,
        source: entry.source,
        factory: entry.factory,
        /** True only for a funded pool of a token that graduated through Launchpad V2. */
        swapSupported: swapBlockedReason === null,
        swapBlockedReason,
        token0: { address: entry.token0, symbol: symbols.get(entry.token0.toLowerCase()) ?? '?' },
        token1: { address: entry.token1, symbol: symbols.get(entry.token1.toLowerCase()) ?? '?' },
        reserve0: formatEther(entry.reserve0),
        reserve1: formatEther(entry.reserve1),
        hasLiquidity,
        liquidityQms: qmsReserve === undefined ? null : formatEther(qmsReserve * 2n),
        priceQms,
        launch: launch
          ? { address: launch.address, name: launch.name, symbol: launch.symbol, graduated: launch.graduated, launchpad: launch.launchpad, launchpadVersion: launch.launchpadVersion }
          : null,
      }
    })

    setCache(res, 5)
    sendJson(res, 200, {
      chainId: CHAIN_ID,
      legacyFactory: FACTORY_ADDRESS,
      dexFactory: dex.factory,
      dexRouter: dex.router,
      wqms,
      offset,
      count: pairs.length,
      v2Total: v2Visible.length,
      pairs,
    })
  } catch (error) {
    sendError(res, error)
  }
}
