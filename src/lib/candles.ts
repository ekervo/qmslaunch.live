import type { TradeRow } from '@/hooks/useTokenHistory'

export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1D'
export type ChartMode = 'mcap' | 'price'

export const TIMEFRAMES: Array<{ id: Timeframe; seconds: number }> = [
  { id: '1m', seconds: 60 },
  { id: '5m', seconds: 300 },
  { id: '15m', seconds: 900 },
  { id: '1h', seconds: 3_600 },
  { id: '4h', seconds: 14_400 },
  { id: '1D', seconds: 86_400 },
]

export const TOTAL_SUPPLY_TOKENS = 1_000_000_000

export interface Candle {
  time: number
  open: number
  high: number
  low: number
  close: number
  /** QMS traded in this bucket. */
  volume: number
  buyVolume: number
}

/** QMS wei per token -> QMS per token (float, for charting only). */
export const priceToNumber = (price: bigint): number => Number(price) / 1e18

/** Group trades into OHLC candles. Each candle opens at the previous close so the chart is continuous. */
export function buildCandles(trades: TradeRow[], seconds: number, mode: ChartMode): Candle[] {
  const scale = mode === 'mcap' ? TOTAL_SUPPLY_TOKENS : 1
  const buckets = new Map<number, Candle>()
  let previousClose: number | undefined
  for (const trade of trades) {
    const value = priceToNumber(trade.price) * scale
    if (!Number.isFinite(value) || value <= 0) continue
    const time = Math.floor(trade.time / seconds) * seconds
    const qms = Number(trade.qms) / 1e18
    const existing = buckets.get(time)
    if (existing) {
      existing.high = Math.max(existing.high, value)
      existing.low = Math.min(existing.low, value)
      existing.close = value
      existing.volume += qms
      if (trade.isBuy) existing.buyVolume += qms
    } else {
      const open = previousClose ?? value
      buckets.set(time, {
        time,
        open,
        high: Math.max(open, value),
        low: Math.min(open, value),
        close: value,
        volume: qms,
        buyVolume: trade.isBuy ? qms : 0,
      })
    }
    previousClose = value
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time)
}
