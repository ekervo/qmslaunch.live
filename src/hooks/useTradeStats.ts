import { useQuery, useQueryClient } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { getAbiItem } from 'viem'
import { LAUNCHPAD_ADDRESSES, QMS_CHAIN_ID } from '@/lib/chain'
import { launchpadAbi } from '@/lib/launchpadAbi'
import { scanRanges } from '@/lib/logs'

/** About 24h of blocks at the 10s target block time. Bounded so a cold start never scans from genesis. */
const LOOKBACK_BLOCKS = 9_000n
const DAY_SECONDS = 86_400

const tradeEvent = getAbiItem({ abi: launchpadAbi, name: 'Trade' })

export interface PricePoint {
  time: number
  /** QMS wei per whole token from the curve's virtual reserves. */
  price: bigint
}

export interface TradeStats {
  volume24h: bigint
  trades24h: number
  series: PricePoint[]
}

interface StatEvent {
  token: string
  qms: bigint
  price: bigint
  time: number
}

export interface TradeStatsResult {
  byToken: Map<string, TradeStats>
  fromBlock: bigint
  headBlock: bigint
  /** Raw events kept so a refresh only has to read the new blocks. */
  events: StatEvent[]
}

const priceOf = (virtualQms: bigint, virtualTokens: bigint) =>
  virtualTokens === 0n ? 0n : (virtualQms * 10n ** 18n) / virtualTokens

function fold(events: StatEvent[]): Map<string, TradeStats> {
  const byToken = new Map<string, TradeStats>()
  for (const event of events) {
    const stats = byToken.get(event.token) ?? { volume24h: 0n, trades24h: 0, series: [] }
    stats.volume24h += event.qms
    stats.trades24h += 1
    stats.series.push({ time: event.time, price: event.price })
    byToken.set(event.token, stats)
  }
  for (const stats of byToken.values()) stats.series.sort((a, b) => a.time - b.time)
  return byToken
}

/** Reads recent Trade events and folds them into per-token 24h volume, trade count and price series. */
export function useTradeStats() {
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  const queryClient = useQueryClient()
  const key = ['trade-stats', LAUNCHPAD_ADDRESSES.join()]
  return useQuery({
    queryKey: key,
    enabled: Boolean(publicClient && LAUNCHPAD_ADDRESSES.length > 0),
    refetchInterval: 20_000,
    structuralSharing: false,
    queryFn: async (): Promise<TradeStatsResult> => {
      if (!publicClient || LAUNCHPAD_ADDRESSES.length === 0) return { byToken: new Map(), fromBlock: 0n, headBlock: 0n, events: [] }

      const previous = queryClient.getQueryData<TradeStatsResult>(key)
      const headBlock = await publicClient.getBlockNumber()
      const windowStart = headBlock > LOOKBACK_BLOCKS ? headBlock - LOOKBACK_BLOCKS : 0n
      const scanFrom = previous && previous.headBlock >= windowStart ? previous.headBlock + 1n : windowStart

      const chunks = await scanRanges(scanFrom, headBlock, (from, to) =>
        publicClient.getLogs({ address: LAUNCHPAD_ADDRESSES, event: tradeEvent, fromBlock: from, toBlock: to }),
      )

      const cutoff = Math.floor(Date.now() / 1000) - DAY_SECONDS
      const events = (previous && previous.headBlock >= windowStart ? previous.events : []).filter((event) => event.time >= cutoff)
      for (const log of chunks.flat()) {
        const { token, qmsAmount, virtualQms, virtualTokens, timestamp } = log.args
        if (!token || qmsAmount === undefined || virtualQms === undefined || virtualTokens === undefined || timestamp === undefined) continue
        const time = Number(timestamp)
        if (time < cutoff) continue
        events.push({ token: token.toLowerCase(), qms: qmsAmount, price: priceOf(virtualQms, virtualTokens), time })
      }
      return { byToken: fold(events), fromBlock: windowStart, headBlock, events }
    },
  })
}
