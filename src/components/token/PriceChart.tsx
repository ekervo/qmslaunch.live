import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts'
import type { TradeRow } from '@/hooks/useTokenHistory'
import { TIMEFRAMES, buildCandles, type ChartMode, type Timeframe } from '@/lib/candles'
import { formatCompact } from '@/lib/format'
import { usePreferences } from '@/lib/preferences'

interface PriceChartProps {
  symbol: string
  trades: TradeRow[]
  loading: boolean
  failed?: boolean
  onRetry?: () => void
}

const UP = '#00e5b0'
const DOWN = '#ff6b7a'

export function PriceChart({ symbol, trades, loading, failed, onRetry }: PriceChartProps) {
  const { theme } = usePreferences()
  const container = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const volumeRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const [mode, setMode] = useState<ChartMode>('mcap')
  const [timeframe, setTimeframe] = useState<Timeframe>('5m')
  const [hoverTime, setHoverTime] = useState<number | undefined>()

  const seconds = TIMEFRAMES.find((entry) => entry.id === timeframe)?.seconds ?? 300
  const candles = useMemo(() => buildCandles(trades, seconds, mode), [trades, seconds, mode])
  const candleByTime = useMemo(() => new Map(candles.map((candle) => [candle.time, candle])), [candles])
  const last = candles[candles.length - 1]
  const hovered = hoverTime === undefined ? undefined : candleByTime.get(hoverTime)
  const shown = hovered ?? (last ? { open: last.open, high: last.high, low: last.low, close: last.close, volume: last.volume } : undefined)

  // Create the chart once per theme.
  useEffect(() => {
    const element = container.current
    if (!element) return
    const dark = theme === 'dark'
    const text = dark ? '#98a3ad' : '#515b62'
    const grid = dark ? 'rgba(238,233,211,0.08)' : 'rgba(34,38,45,0.1)'
    const chart = createChart(element, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: text, fontFamily: "'IBM Plex Sans', sans-serif" },
      grid: { vertLines: { color: grid }, horzLines: { color: grid } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.22 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
      crosshair: { mode: CrosshairMode.Normal },
    })
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      wickUpColor: UP,
      wickDownColor: DOWN,
      borderVisible: false,
      priceFormat: { type: 'custom', minMove: 1e-12, formatter: (value: number) => formatCompact(value) },
    })
    const volumeSeries = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: '', lastValueVisible: false, priceLineVisible: false })
    volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } })
    chartRef.current = chart
    candleRef.current = candleSeries
    volumeRef.current = volumeSeries

    chart.subscribeCrosshairMove((param) => setHoverTime(param.time ? Number(param.time) : undefined))

    return () => {
      chart.remove()
      chartRef.current = null
      candleRef.current = null
      volumeRef.current = null
    }
  }, [theme])

  // Push data and fit the view when the series or timeframe changes.
  useEffect(() => {
    const candleSeries = candleRef.current
    const volumeSeries = volumeRef.current
    if (!candleSeries || !volumeSeries) return
    candleSeries.setData(candles.map((c) => ({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close })))
    volumeSeries.setData(
      candles.map((c) => ({ time: c.time as UTCTimestamp, value: c.volume, color: c.close >= c.open ? 'rgba(0,229,176,0.4)' : 'rgba(255,107,122,0.4)' })),
    )
    chartRef.current?.timeScale().fitContent()
  }, [candles, theme])

  const toggle = (active: boolean) => ({
    background: active ? 'rgb(var(--tint) / 0.14)' : 'transparent',
    color: active ? 'var(--ink)' : 'var(--subtle)',
  })

  return (
    <section className="glass-card rounded-3xl p-4 sm:p-5" aria-label="Price chart">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Chart type" className="flex gap-1 rounded-xl p-1 glass-inner">
          {(['mcap', 'price'] as const).map((value) => (
            <button key={value} onClick={() => setMode(value)} aria-pressed={mode === value} className="min-h-9 rounded-lg px-3 text-sm font-semibold" style={toggle(mode === value)}>
              {value === 'mcap' ? 'MCap' : 'Price'}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Timeframe" className="flex gap-1 rounded-xl p-1 glass-inner">
          {TIMEFRAMES.map((entry) => (
            <button key={entry.id} onClick={() => setTimeframe(entry.id)} aria-pressed={timeframe === entry.id} className="min-h-9 rounded-lg px-2.5 text-xs font-semibold" style={toggle(timeframe === entry.id)}>
              {entry.id}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>
        <span>{symbol} {mode === 'mcap' ? 'market cap' : 'price'} (QMS)</span>
        {shown && (
          <>
            <span>O <b style={{ color: shown.close >= shown.open ? UP : DOWN }}>{formatCompact(shown.open)}</b></span>
            <span>H <b style={{ color: shown.close >= shown.open ? UP : DOWN }}>{formatCompact(shown.high)}</b></span>
            <span>L <b style={{ color: shown.close >= shown.open ? UP : DOWN }}>{formatCompact(shown.low)}</b></span>
            <span>C <b style={{ color: shown.close >= shown.open ? UP : DOWN }}>{formatCompact(shown.close)}</b></span>
            <span>Vol <b style={{ color: 'var(--ink-2)' }}>{formatCompact(shown.volume)} QMS</b></span>
          </>
        )}
      </div>

      <div className="relative h-[340px] sm:h-[400px]">
        <div ref={container} className="absolute inset-0" />
        {candles.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-sm" style={{ color: 'var(--subtle)' }}>
            {loading ? 'Loading trade history...' : failed ? (
              <span>
                Could not read trade history from the RPC.{' '}
                <button className="font-semibold underline" style={{ color: 'var(--accent-hover)' }} onClick={onRetry}>Retry</button>
              </span>
            ) : 'No trades yet. The chart starts with the first buy.'}
          </div>
        )}
      </div>
    </section>
  )
}
