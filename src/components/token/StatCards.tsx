import { formatCompact, formatSmall } from '@/lib/format'

interface StatCardsProps {
  price: number
  marketCap: number
  change24h: number
  volume24h: number
  volumeAll: number
  holders: number | undefined
  trades: number
}

function Card({ label, children, note }: { label: string; children: React.ReactNode; note?: string }) {
  return (
    <div className="glass-card rounded-2xl p-4">
      <div className="label-caps">{label}</div>
      <div className="display mt-1.5 text-2xl font-bold tabular-nums">{children}</div>
      {note && <div className="mt-1 text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>{note}</div>}
    </div>
  )
}

export function StatCards({ price, marketCap, change24h, volume24h, volumeAll, holders, trades }: StatCardsProps) {
  const changeColor = change24h > 0 ? 'var(--success)' : change24h < 0 ? 'var(--danger)' : 'var(--subtle)'
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Card label="Price">
        {formatSmall(price)} <span className="text-sm font-medium" style={{ color: 'var(--subtle)' }}>QMS</span>
        <div className="mt-1 text-xs font-semibold" style={{ color: changeColor }}>
          {change24h > 0 ? '+' : ''}
          {Math.abs(change24h) < 0.005 ? '0' : change24h.toFixed(2)}% 24h
        </div>
      </Card>
      <Card label="Market cap" note="curve price x 1B supply">
        {formatCompact(marketCap)} <span className="text-sm font-medium" style={{ color: 'var(--subtle)' }}>QMS</span>
      </Card>
      <Card label="24h volume" note={`${formatCompact(volumeAll)} QMS all-time`}>
        {formatCompact(volume24h)} <span className="text-sm font-medium" style={{ color: 'var(--subtle)' }}>QMS</span>
      </Card>
      <Card label="Holders" note={`${trades} ${trades === 1 ? 'trade' : 'trades'}`}>
        {holders === undefined ? '...' : holders}
      </Card>
      <Card label="Creator fee" note="of every trading fee">
        70%
        <div className="mt-1 text-xs font-medium" style={{ color: 'var(--subtle)' }}>+ 30% platform</div>
      </Card>
    </div>
  )
}
