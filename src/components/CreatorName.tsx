import { avatarHue, shortAddress } from '@/lib/format'

interface CreatorNameProps {
  address: string
  /** Profile name, when the wallet set one. */
  name?: string
  /** Show the coloured dot before the name. */
  dot?: boolean
  className?: string
}

/** A creator shown by profile name, or by wallet address when no name was set. */
export function CreatorName({ address, name, dot = true, className = '' }: CreatorNameProps) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-2 ${className}`} title={name ? `${name} (${address})` : address}>
      {dot && <span className="size-5 shrink-0 rounded-full" style={{ background: `hsl(${avatarHue(address)} 55% 50%)` }} aria-hidden="true" />}
      {name ? <span className="max-w-[140px] truncate font-semibold">{name}</span> : <span className="mono">{shortAddress(address)}</span>}
    </span>
  )
}
