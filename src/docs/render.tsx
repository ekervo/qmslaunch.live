import type { ReactNode } from 'react'
import { Link } from '@/lib/router'

export interface DocContext {
  target: string
  fee: string
  launchpad: string
  router: string
  factory: string
  dexRouter: string
  launchpadV2: string
  lpVault: string
  extRouter: string
  extFactory: string
  extWqms: string
  usdc: string
  usdt: string
  weth: string
  wbtc: string
  profiles: string
  dexFactory: string
  wqms: string
  /** This site's origin, used in API examples. */
  origin: string
  startCap: string
  gradCap: string
}

/** Replace {placeholders} with live values. Unknown placeholders are left as-is. */
export function fill(text: string, context: DocContext): string {
  return text.replace(/\{(target|fee|launchpad|launchpadV2|lpVault|extRouter|extFactory|extWqms|usdc|usdt|weth|wbtc|profiles|router|factory|dexRouter|dexFactory|wqms|origin|startCap|gradCap)\}/g, (_, key: keyof DocContext) => context[key])
}

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g

/** Render **bold**, `code` and [label](href) without using innerHTML. */
export function renderInline(raw: string, context: DocContext): ReactNode[] {
  return fill(raw, context)
    .split(INLINE)
    .filter((part) => part !== '')
    .map((part, index) => {
      if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>
      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code key={index} className="mono rounded-md px-1.5 py-0.5 text-[0.85em]" style={{ background: 'rgb(var(--tint) / 0.09)' }}>
            {part.slice(1, -1)}
          </code>
        )
      }
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part)
      if (link) {
        const [, label, href] = link
        const style = { color: 'var(--accent-hover)' }
        return href.startsWith('/') ? (
          <Link key={index} to={href} className="underline underline-offset-2" style={style}>{label}</Link>
        ) : (
          <a key={index} href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2" style={style}>{label}</a>
        )
      }
      return part
    })
}
