import type { Address } from 'viem'
import type { Row } from '@/lib/exploreRows'
import { useMoney } from '@/hooks/useMoney'
import { timeAgo } from '@/lib/format'
import type { TokenMetadata } from '@/lib/metadata'
import { StatusBadge } from '@/components/StatusBadge'
import { TokenAvatar } from '@/components/TokenAvatar'

interface TokenGridCardProps {
  row: Row
  metadata: TokenMetadata | undefined
  nowMs: number
  onOpen: (token: Address) => void
}

/** Card version of a launch for the grid view. */
export function TokenGridCard({ row, metadata, nowMs, onOpen }: TokenGridCardProps) {
  const money = useMoney()
  const { info, stage } = row
  const up = row.change > 0
  const down = row.change < 0
  return (
    <button
      onClick={() => onOpen(info.token)}
      className="glass-card flex flex-col gap-3 rounded-3xl p-4 text-left transition-transform duration-200 hover:-translate-y-1"
      aria-label={`Open ${info.name}`}
    >
      <div className="flex items-center gap-3">
        <TokenAvatar address={info.token} symbol={info.symbol} image={metadata?.image} size={48} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{info.name}</div>
          <div className="mono text-xs" style={{ color: 'var(--subtle)' }}>${info.symbol} · {timeAgo(Number(info.createdAt), nowMs)}</div>
        </div>
        <StatusBadge stage={stage} version={info.version} />
      </div>
      {metadata?.description && (
        <p className="line-clamp-2 text-sm text-pretty" style={{ color: 'var(--muted)' }}>{metadata.description}</p>
      )}
      <div>
        <div className="mb-1 flex justify-between text-xs" style={{ color: 'var(--subtle)' }}>
          <span>{stage === 'graduated' ? 'Graduated' : 'Graduation'}</span>
          <span className="tabular-nums">{(row.graduation * 100).toFixed(1)}%</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full" style={{ background: 'rgb(var(--tint) / 0.1)' }}>
          <div className="h-full origin-left rounded-full" style={{ width: '100%', transform: `scaleX(${row.graduation})`, background: stage === 'graduated' ? 'var(--success)' : 'var(--accent)' }} />
        </div>
      </div>
      <div className="flex items-end justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-[0.08em]" style={{ color: 'var(--subtle)' }}>Market cap</div>
          <div className="font-bold tabular-nums">{money.wei(row.marketCap, 2)}</div>
        </div>
        <div className="text-sm font-bold tabular-nums" style={{ color: up ? 'var(--success)' : down ? 'var(--danger)' : 'var(--subtle)' }}>
          {up ? '▲ +' : down ? '▼ ' : ''}
          {Math.abs(row.change) < 0.005 ? '0%' : `${row.change.toFixed(2)}%`}
        </div>
      </div>
    </button>
  )
}
