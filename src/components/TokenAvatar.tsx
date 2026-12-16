import { avatarHue } from '@/lib/format'

interface TokenAvatarProps {
  address: string
  symbol: string
  /** Validated image data URL from the creator's metadata. */
  image?: string
  size?: number
  /** Stretch to fill the parent (the parent sets the size). */
  fill?: boolean
}

export function TokenAvatar({ address, symbol, image, size = 44, fill = false }: TokenAvatarProps) {
  const box = fill ? { width: '100%', height: '100%' } : { width: size, height: size }
  const hue = avatarHue(address)
  const radius = Math.max(12, size * 0.28)
  if (image) {
    return (
      <img
        src={image}
        alt={`${symbol} logo`}
        width={size}
        height={size}
        className="shrink-0 object-cover"
        style={{ ...box, borderRadius: fill ? 0 : radius, border: fill ? 'none' : '1px solid var(--border)' }}
      />
    )
  }
  return (
    <div
      className="display flex shrink-0 items-center justify-center font-bold"
      style={{
        ...box,
        borderRadius: fill ? 0 : radius,
        fontSize: size * 0.34,
        background: `linear-gradient(145deg, hsl(${hue} 45% 38%), hsl(${(hue + 30) % 360} 40% 24%))`,
        color: '#f9faf3',
        border: '1px solid rgba(255,255,255,0.14)',
      }}
      aria-hidden="true"
    >
      {symbol.slice(0, 3)}
    </div>
  )
}
