import { useState } from 'react'
import { sanitizeDecimal } from '@/lib/format'

const PRESETS = [50, 100, 300, 500]

interface SlippageControlProps {
  bps: number
  onChange: (bps: number) => void
}

export function SlippageControl({ bps, onChange }: SlippageControlProps) {
  const [custom, setCustom] = useState('')
  const isPreset = PRESETS.includes(bps) && custom === ''

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="label-caps">Slippage tolerance</span>
        <span className="text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>
          {(bps / 100).toFixed(2)}%
        </span>
      </div>
      <div className="flex gap-2">
        {PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => {
              setCustom('')
              onChange(preset)
            }}
            className="min-h-11 flex-1 rounded-xl text-xs font-semibold tabular-nums transition-colors"
            style={{
              background: bps === preset && isPreset ? 'var(--accent)' : 'rgb(var(--tint) / 0.06)',
              color: bps === preset && isPreset ? 'var(--on-accent)' : 'var(--ink-2)',
            }}
            aria-pressed={bps === preset && isPreset}
          >
            {preset / 100}%
          </button>
        ))}
        <label className="relative min-h-11 flex-1">
          <input
            inputMode="decimal"
            value={custom}
            placeholder="Custom"
            aria-label="Custom slippage percent"
            onChange={(event) => {
              const next = sanitizeDecimal(event.target.value)
              if (next === undefined) return
              setCustom(next)
              const parsed = Number(next)
              if (next !== '' && Number.isFinite(parsed) && parsed > 0 && parsed <= 50) onChange(Math.round(parsed * 100))
            }}
            className="h-full min-h-11 w-full rounded-xl px-2 text-center text-xs font-semibold tabular-nums outline-none"
            style={{
              background: custom ? 'rgba(240,221,72,0.18)' : 'rgb(var(--tint) / 0.06)',
              color: 'var(--ink)',
              border: custom ? '1px solid var(--accent)' : '1px solid transparent',
            }}
          />
        </label>
      </div>
    </div>
  )
}
