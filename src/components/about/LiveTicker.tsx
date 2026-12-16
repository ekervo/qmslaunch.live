import { useMemo } from 'react'
import { useTokenList } from '@/hooks/useTokens'
import { useNow } from '@/hooks/useNow'
import { useCopy } from '@/i18n/useCopy'
import { LAUNCHPAD_ADDRESS } from '@/lib/chain'
import { shortAddress, timeAgo } from '@/lib/format'
import { Link } from '@/lib/router'

/** Scrolling strip of real launches and graduations read from the contract. */
export function LiveTicker() {
  const copy = useCopy().about
  const { data } = useTokenList()
  const now = useNow(30_000)

  const items = useMemo(
    () =>
      (data?.tokens ?? []).slice(0, 14).map((info) => ({
        key: info.token,
        token: info.token,
        symbol: info.symbol,
        graduated: info.graduated,
        text: `${info.graduated ? copy.graduatedLabel : copy.new} · ${copy.launchedBy} ${shortAddress(info.creator)} · ${timeAgo(Number(info.createdAt), now)}`,
      })),
    [data, copy, now],
  )

  return (
    <div className="glass-card flex items-center gap-4 overflow-hidden rounded-2xl px-4 py-3">
      <div className="flex shrink-0 items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--success)' }}>
        <span className="relative flex size-2">
          <span className="animate-ping-soft absolute inline-flex size-full rounded-full" style={{ background: 'var(--success)' }} />
          <span className="relative inline-flex size-2 rounded-full" style={{ background: 'var(--success)' }} />
        </span>
        {copy.live}
      </div>
      {items.length === 0 || !LAUNCHPAD_ADDRESS ? (
        <p className="truncate text-sm" style={{ color: 'var(--subtle)' }}>{copy.liveEmpty}</p>
      ) : (
        <div className="marquee-pause relative min-w-0 flex-1 overflow-hidden" style={{ maskImage: 'linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent)' }}>
          <div className="animate-marquee-slow flex w-max gap-8">
            {[...items, ...items].map((item, index) => (
              <Link key={`${item.key}-${index}`} to={`/token/${item.token}`} className="flex shrink-0 items-center gap-2 text-sm">
                <span className="mono font-semibold" style={{ color: item.graduated ? 'var(--success)' : 'var(--accent-hover)' }}>${item.symbol}</span>
                <span style={{ color: 'var(--muted)' }}>{item.text}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
