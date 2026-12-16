import { useId } from 'react'

interface BrandMarkProps {
  /** Rendered width in px. */
  width?: number
  /** Show the DSA-44 label on the front card (only legible from ~60px up). */
  label?: boolean
  className?: string
}

/** Three stacked, slanted cards: the QMS PAD mark. */
export function BrandMark({ width = 44, label = false, className }: BrandMarkProps) {
  const id = useId()
  const light = `${id}-light`
  const blue = `${id}-blue`
  return (
    <svg viewBox="0 0 62 27" width={width} height={(width * 27) / 62} className={className} aria-hidden="true">
      <defs>
        <linearGradient id={light} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e3a6ec" />
        </linearGradient>
        <linearGradient id={blue} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#3b8bff" />
          <stop offset="1" stopColor="#d9a7ee" />
        </linearGradient>
      </defs>
      <g transform="translate(4 0)">
        <rect transform="translate(12 0) skewX(-16)" width="42" height="12" rx="3.2" fill={`url(#${light})`} />
        <rect transform="translate(6 6.5) skewX(-16)" width="42" height="12" rx="3.2" fill={`url(#${blue})`} />
        <rect transform="translate(0.5 13) skewX(-16)" width="42" height="12" rx="3.2" fill={`url(#${light})`} />
        {label ? (
          <text x="24" y="21.4" fontSize="5" fontWeight="800" fill="#0c091a" fontFamily="'IBM Plex Mono', monospace">DSA-44</text>
        ) : null}
      </g>
    </svg>
  )
}

interface BrandLogoProps {
  size?: 'sm' | 'lg'
}

/** Mark + "QMS PAD" wordmark. */
export function BrandLogo({ size = 'sm' }: BrandLogoProps) {
  const large = size === 'lg'
  return (
    <span className="inline-flex items-center gap-2.5">
      <BrandMark width={large ? 84 : 46} label={large} />
      <span className={`display brand-wordmark leading-none tracking-wide ${large ? 'text-4xl' : 'text-xl'}`}>QMS PAD</span>
    </span>
  )
}
