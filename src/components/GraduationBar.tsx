import { formatQms } from '@/lib/format'

interface GraduationBarProps {
  realQms: bigint
  /** The token's own graduation target (snapshotted at creation). */
  target: bigint
  graduated: boolean
}

/** Graduation progress: realQms collected out of the token's graduation target. */
export function GraduationBar({ realQms, target, graduated }: GraduationBarProps) {
  const fraction = graduated ? 1 : Math.min(1, target === 0n ? 0 : Number((realQms * 10_000n) / target) / 10_000)
  const label = formatQms(graduated ? target : realQms, 2)
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-xs">
        <span className="label-caps">Graduation</span>
        <span className="font-semibold tabular-nums" style={{ color: 'var(--ink-2)' }}>
          {label} / {formatQms(target, 2)} QMS
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full"
        style={{ background: 'rgb(var(--tint) / 0.08)' }}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(fraction * 100)}
        aria-label="Graduation progress"
      >
        <div
          className="h-full origin-left rounded-full transition-transform duration-500"
          style={{ width: '100%', transform: `scaleX(${fraction})`, background: graduated ? 'var(--success)' : 'var(--accent)' }}
        />
      </div>
      <div className="mt-1 text-right text-[11px] tabular-nums" style={{ color: 'var(--subtle)' }}>
        {(fraction * 100).toFixed(1)}%
      </div>
    </div>
  )
}
