import { useMemo } from 'react'
import { useCopy } from '@/i18n/useCopy'

const WIDTH = 520
const HEIGHT = 260
const PAD = { left: 40, right: 18, top: 16, bottom: 34 }

/**
 * Illustrative constant-product curve: price = k / (Y0 - sold)^2 while 0..800M of 1,066.67M virtual
 * tokens are sold. The shape is the real one; the axes are normalised.
 */
export function CurveChart() {
  const copy = useCopy().about.flow
  const { line, area, end } = useMemo(() => {
    const virtualTokens = 1_066.666_666
    const points: Array<[number, number]> = []
    for (let i = 0; i <= 80; i++) {
      const sold = (800 * i) / 80
      points.push([sold / 800, 1 / (virtualTokens - sold) ** 2])
    }
    const minPrice = points[0][1]
    const maxPrice = points[points.length - 1][1]
    const innerW = WIDTH - PAD.left - PAD.right
    const innerH = HEIGHT - PAD.top - PAD.bottom
    const mapped = points.map(([x, price]) => [
      PAD.left + x * innerW,
      PAD.top + innerH - ((price - minPrice) / (maxPrice - minPrice)) * innerH,
    ])
    const path = mapped.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
    const last = mapped[mapped.length - 1]
    return {
      line: path,
      area: `${path} L${last[0].toFixed(1)},${PAD.top + innerH} L${PAD.left},${PAD.top + innerH} Z`,
      end: last,
    }
  }, [])

  return (
    <figure className="glass-card rounded-3xl p-5">
      <figcaption className="mb-3 flex items-center justify-between text-xs">
        <span className="label-caps">{copy.curveLabel}</span>
        <span className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--success)' }}>
          <span className="relative flex size-2">
            <span className="animate-ping-soft absolute inline-flex size-full rounded-full" style={{ background: 'var(--success)' }} />
            <span className="relative inline-flex size-2 rounded-full" style={{ background: 'var(--success)' }} />
          </span>
          {copy.targetLabel}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="w-full" role="img" aria-label={copy.curveLabel}>
        <defs>
          <linearGradient id="curve-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#f0dd48" stopOpacity="0.7" />
            <stop offset="100%" stopColor="#f0dd48" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((fraction) => (
          <line
            key={fraction}
            x1={PAD.left}
            x2={WIDTH - PAD.right}
            y1={PAD.top + (HEIGHT - PAD.top - PAD.bottom) * fraction}
            y2={PAD.top + (HEIGHT - PAD.top - PAD.bottom) * fraction}
            stroke="currentColor"
            strokeOpacity="0.1"
          />
        ))}
        <path d={area} fill="url(#curve-fill)" />
        <path d={line} pathLength={1} fill="none" style={{ stroke: 'var(--ink)' }} strokeWidth="3" strokeLinecap="round" className="draw-path" />
        <circle cx={end[0]} cy={end[1]} r="5" fill="#00e5b0" />
        <circle cx={end[0]} cy={end[1]} r="5" fill="none" stroke="#00e5b0" className="animate-ping-soft" style={{ transformOrigin: `${end[0]}px ${end[1]}px` }} />
        <text x={PAD.left} y={HEIGHT - 10} fontSize="11" fill="currentColor" fillOpacity="0.6">0</text>
        <text x={WIDTH - PAD.right} y={HEIGHT - 10} fontSize="11" textAnchor="end" fill="currentColor" fillOpacity="0.6">800M · {copy.curveX}</text>
        <text x={12} y={PAD.top + 8} fontSize="11" fill="currentColor" fillOpacity="0.6">{copy.curveY}</text>
      </svg>
    </figure>
  )
}
