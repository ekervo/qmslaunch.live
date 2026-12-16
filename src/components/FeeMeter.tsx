import { Timer, ShieldCheck } from 'lucide-react'
import { useNow } from '@/hooks/useNow'
import { feeStateAt } from '@/lib/fee'
import { formatBps } from '@/lib/format'

interface FeeMeterProps {
  createdAt: bigint
  compact?: boolean
}

/** Live 60s anti-sniper countdown and the 10.00% to 1.00% dynamic fee meter. */
export function FeeMeter({ createdAt, compact = false }: FeeMeterProps) {
  const now = useNow(250)
  const state = feeStateAt(createdAt, now)

  if (compact) {
    return (
      <div className="flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5" style={{ color: state.inWindow ? 'var(--warn)' : 'var(--subtle)' }}>
          {state.inWindow ? <Timer className="size-3.5" /> : <ShieldCheck className="size-3.5" />}
          {state.inWindow ? `Anti-sniper ${state.secondsLeft}s` : 'Standard fee'}
        </span>
        <span className="font-semibold tabular-nums" style={{ color: 'var(--ink-2)' }}>
          {formatBps(state.feeBps)}
        </span>
      </div>
    )
  }

  return (
    <div className="rounded-2xl p-4 glass-inner">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="label-caps">Trading fee now</div>
          <div className="display mt-1 text-3xl font-bold tabular-nums" style={{ color: 'var(--ink)' }}>
            {formatBps(state.feeBps)}
          </div>
        </div>
        <div className="text-right">
          <div className="label-caps">{state.inWindow ? 'Anti-sniper window' : 'Window'}</div>
          <div
            className="mono mt-1 flex items-center justify-end gap-1.5 text-lg font-medium tabular-nums"
            style={{ color: state.inWindow ? 'var(--warn)' : 'var(--success)' }}
          >
            {state.inWindow ? <Timer className="size-4" /> : <ShieldCheck className="size-4" />}
            {state.inWindow ? `00:${String(state.secondsLeft).padStart(2, '0')}` : 'Ended'}
          </div>
        </div>
      </div>

      <div className="mt-4 h-2 overflow-hidden rounded-full" style={{ background: 'rgb(var(--tint) / 0.08)' }}>
        <div
          className="h-full origin-left rounded-full transition-transform duration-300 ease-linear"
          style={{
            width: '100%',
            transform: `scaleX(${state.progress})`,
            background: state.inWindow ? 'var(--warn)' : 'var(--success)',
          }}
        />
      </div>
      <div className="mt-2 flex justify-between text-[11px] tabular-nums" style={{ color: 'var(--subtle)' }}>
        <span>1.00% after 60s</span>
        <span>10.00% at launch</span>
      </div>
      <p className="mt-2 text-xs" style={{ color: 'var(--subtle)' }}>
        Fee falls 0.15% every second. 70% goes to the creator, 30% to the platform.
      </p>
    </div>
  )
}
