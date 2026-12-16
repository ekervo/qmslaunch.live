interface SparklineProps {
  /** Prices as numbers, oldest first. */
  values: number[]
  label: string
  width?: number
  height?: number
}

/** Tiny price chart. Draws nothing but a dash when there are fewer than two real data points. */
export function Sparkline({ values, label, width = 96, height = 32 }: SparklineProps) {
  if (values.length < 2) {
    return (
      <span className="text-xs" style={{ color: 'var(--subtle)' }} aria-label={`${label}: no trades in the last 24 hours`}>
        —
      </span>
    )
  }
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  const step = width / (values.length - 1)
  const points = values
    .map((value, index) => `${(index * step).toFixed(1)},${(height - 3 - ((value - min) / range) * (height - 6)).toFixed(1)}`)
    .join(' ')
  const up = values[values.length - 1] >= values[0]
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      <polyline
        points={points}
        fill="none"
        stroke={up ? 'var(--success)' : 'var(--danger)'}
        strokeWidth="1.6"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  )
}
