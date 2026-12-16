import { formatEther } from 'viem'
import type { TokenInfo } from '@/hooks/useTokens'
import type { TradeStats } from '@/hooks/useTradeStats'
import { stageOf, type TokenStage } from '@/components/StatusBadge'

const TOTAL_SUPPLY = 1_000_000_000n * 10n ** 18n
const INITIAL_VIRTUAL_TOKENS = 1_066_666_666_666_666_666_666_666_667n
const DAY_SECONDS = 86_400

export type SortKey = 'marketCap' | 'volume' | 'trades' | 'change' | 'age' | 'graduation'
export type Filter = 'all' | 'live' | 'graduated'

export interface Row {
  info: TokenInfo
  stage: TokenStage
  price: bigint
  marketCap: bigint
  volume: bigint
  trades: number
  change: number
  values: number[]
  graduation: number
}

export function buildRow(info: TokenInfo, stats: TradeStats | undefined, nowSec: number): Row {
  // Every token starts at its own price: (target / 3) / 1,066,666,666.67 tokens.
  const initialPrice = (info.initVirtualQms * 10n ** 18n) / INITIAL_VIRTUAL_TOKENS
  const price = info.virtualTokens === 0n ? 0n : (info.virtualQms * 10n ** 18n) / info.virtualTokens
  const launchedInWindow = nowSec - Number(info.createdAt) < DAY_SECONDS
  const series = stats?.series ?? []
  const baseline = launchedInWindow ? initialPrice : (series[0]?.price ?? price)
  const change = baseline === 0n ? 0 : Number((price * 10_000n) / baseline) / 100 - 100
  const points = series.map((point) => Number(formatEther(point.price)))
  const values = launchedInWindow && points.length > 0 ? [Number(formatEther(initialPrice)), ...points] : points
  if (values.length > 0) values.push(Number(formatEther(price)))
  const graduation = info.graduated ? 1 : Math.min(1, info.graduationTargetAtCreate === 0n ? 0 : Number((info.realQms * 10_000n) / info.graduationTargetAtCreate) / 10_000)
  return {
    info,
    stage: stageOf(info),
    price,
    marketCap: (price * TOTAL_SUPPLY) / 10n ** 18n,
    volume: stats?.volume24h ?? 0n,
    trades: stats?.trades24h ?? 0,
    change: stats && stats.series.length > 0 ? change : 0,
    values,
    graduation,
  }
}

export function compare(a: Row, b: Row, key: SortKey): number {
  switch (key) {
    case 'marketCap':
      return a.marketCap === b.marketCap ? 0 : a.marketCap > b.marketCap ? 1 : -1
    case 'volume':
      return a.volume === b.volume ? 0 : a.volume > b.volume ? 1 : -1
    case 'trades':
      return a.trades - b.trades
    case 'change':
      return a.change - b.change
    case 'age':
      return Number(a.info.createdAt - b.info.createdAt)
    case 'graduation':
      return a.graduation - b.graduation
  }
}

