import { useState } from 'react'
import type { AssetSymbol } from '@/lib/qwap'

/** Official token logos, the same images testnet.qwap.xyz shows (served from /public/tokens). */
const LOGO: Record<AssetSymbol | 'WQMS', string> = {
  QMS: '/tokens/qms.png',
  WQMS: '/tokens/wqms.png',
  USDC: '/tokens/usdc.png',
  USDT: '/tokens/usdt.png',
  WETH: '/tokens/weth.png',
  WBTC: '/tokens/wbtc.png',
}

/** Fallback round logos (plain SVG), used only if an official image fails to load. */
const STYLE: Record<AssetSymbol | 'WQMS', { bg: string; fg: string; glyph: 'q' | '$' | 'eth' | 'btc' }> = {
  QMS: { bg: '#f0dd48', fg: '#22262d', glyph: 'q' },
  WQMS: { bg: '#e9d96a', fg: '#22262d', glyph: 'q' },
  USDC: { bg: '#2775ca', fg: '#ffffff', glyph: '$' },
  USDT: { bg: '#26a17b', fg: '#ffffff', glyph: '$' },
  WETH: { bg: '#627eea', fg: '#ffffff', glyph: 'eth' },
  WBTC: { bg: '#f7931a', fg: '#ffffff', glyph: 'btc' },
}

export function AssetIcon({ symbol, size = 28 }: { symbol: AssetSymbol | 'WQMS'; size?: number }) {
  const [failed, setFailed] = useState(false)
  const { bg, fg, glyph } = STYLE[symbol]
  if (!failed) {
    return (
      <img
        src={LOGO[symbol]}
        alt={`${symbol} logo`}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label={`${symbol} logo`} className="shrink-0">
      <circle cx="16" cy="16" r="16" fill={bg} />
      {glyph === 'q' && (
        <g fill="none" stroke={fg} strokeWidth="3" strokeLinecap="round">
          <circle cx="15.5" cy="15" r="6.5" />
          <path d="M19.5 19.5 24 24" />
        </g>
      )}
      {glyph === '$' && (
        <g fill="none" stroke={fg} strokeWidth="2.4" strokeLinecap="round">
          <path d="M20 12.2c-.6-1.4-2.2-2.2-4-2.2-2.2 0-3.8 1.1-3.8 2.8 0 4 8 1.6 8 5.6 0 1.7-1.7 2.8-4.2 2.8-2 0-3.6-.9-4.2-2.4" />
          <path d="M16 7.5v17" />
        </g>
      )}
      {glyph === 'eth' && (
        <g fill={fg}>
          <path d="M16 5 9.5 16 16 19.8 22.5 16z" opacity=".95" />
          <path d="M16 21.2 9.5 17.4 16 27l6.5-9.6z" opacity=".75" />
        </g>
      )}
      {glyph === 'btc' && (
        <g fill="none" stroke={fg} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 9.5h5.2a3 3 0 0 1 0 6H12m0 0h5.8a3.2 3.2 0 0 1 0 6.5H12M12 9.5V22M14.5 7.5v2M14.5 22v2M17.5 7.5v2M17.5 22v2" />
        </g>
      )}
    </svg>
  )
}
