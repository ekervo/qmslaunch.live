import { useRef } from 'react'
import type { Address } from 'viem'
import { ChevronLeft, ChevronRight, Flame } from 'lucide-react'
import type { Row } from '@/lib/exploreRows'
import { useMoney } from '@/hooks/useMoney'
import type { TokenMetadata } from '@/lib/metadata'
import { TokenAvatar } from '@/components/TokenAvatar'

interface TrendingCarouselProps {
  rows: Row[]
  metadata: Map<string, TokenMetadata>
  onOpen: (token: Address) => void
}

/** Horizontally scrolling cards for the tokens with the most trading volume in the last 24 hours. */
export function TrendingCarousel({ rows, metadata, onOpen }: TrendingCarouselProps) {
  const money = useMoney()
  const scroller = useRef<HTMLDivElement>(null)
  if (rows.length === 0) return null

  const scrollBy = (direction: 1 | -1) => {
    const element = scroller.current
    if (!element) return
    element.scrollBy({ left: direction * Math.max(220, element.clientWidth * 0.8), behavior: 'smooth' })
  }

  const arrowStyle = { background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--ink)' }

  return (
    <section aria-labelledby="trending-title" className="mb-8">
      <div className="mb-4 flex items-center justify-between">
        <h2 id="trending-title" className="display flex items-center gap-2 text-2xl">
          <Flame className="size-5" style={{ color: 'var(--accent-text)' }} /> Trending
        </h2>
        <div className="flex gap-2">
          <button onClick={() => scrollBy(-1)} aria-label="Scroll trending left" className="flex size-11 items-center justify-center rounded-full" style={arrowStyle}>
            <ChevronLeft className="size-5" />
          </button>
          <button onClick={() => scrollBy(1)} aria-label="Scroll trending right" className="flex size-11 items-center justify-center rounded-full" style={arrowStyle}>
            <ChevronRight className="size-5" />
          </button>
        </div>
      </div>

      <div ref={scroller} className="-mx-1 flex snap-x gap-4 overflow-x-auto px-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {rows.map((row, index) => {
          const { info } = row
          const image = metadata.get(info.token.toLowerCase())?.image
          const up = row.change > 0
          const down = row.change < 0
          return (
            <button
              key={info.token}
              onClick={() => onOpen(info.token)}
              className="glass-card group w-44 shrink-0 snap-start rounded-3xl p-3 text-left transition-transform duration-200 hover:-translate-y-1 sm:w-48"
              aria-label={`Open ${info.name}, trending number ${index + 1}`}
            >
              <div className="relative">
                <div className="aspect-square w-full overflow-hidden rounded-2xl">
                  <TokenAvatar address={info.token} symbol={info.symbol} image={image} size={192} fill />
                </div>
                <span
                  className="absolute left-2 top-2 rounded-full px-2.5 py-1 text-xs font-bold"
                  style={{ background: 'var(--ink)', color: 'var(--bg)' }}
                >
                  #{index + 1}
                </span>
              </div>
              <div className="mt-3 truncate font-semibold">{info.name}</div>
              <div className="mono truncate text-xs" style={{ color: 'var(--subtle)' }}>{info.symbol}</div>
              <div className="mt-2 flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold tabular-nums">{money.wei(row.marketCap, 2)}</div>
                  <div className="text-[11px]" style={{ color: 'var(--subtle)' }}>market cap</div>
                </div>
                <div className="text-xs font-bold tabular-nums" style={{ color: up ? 'var(--success)' : down ? 'var(--danger)' : 'var(--subtle)' }}>
                  {up ? '▲ +' : down ? '▼ ' : ''}
                  {Math.abs(row.change) < 0.005 ? '0%' : `${row.change.toFixed(2)}%`}
                </div>
              </div>
            </button>
          )
        })}
      </div>
    </section>
  )
}
