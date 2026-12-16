import { Globe, Send } from 'lucide-react'
import type { TokenMetadata } from '@/lib/metadata'

function XMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden="true">
      <path d="M18.244 2H21.5l-7.19 8.21L22.75 22h-6.6l-5.17-6.76L5.06 22H1.8l7.7-8.8L1.5 2h6.77l4.67 6.17L18.24 2Zm-1.16 18h1.83L7.2 3.9H5.24L17.08 20Z" />
    </svg>
  )
}

const linkClass = 'flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold'

export function AboutCard({ metadata, loading }: { metadata: TokenMetadata | undefined; loading: boolean }) {
  const hasLinks = Boolean(metadata?.x || metadata?.telegram || metadata?.website)
  return (
    <section className="glass-card rounded-3xl p-5" aria-labelledby="about-heading">
      <h2 id="about-heading" className="display text-lg font-bold">About</h2>
      {metadata?.description ? (
        <p className="mt-3 whitespace-pre-line break-words text-pretty" style={{ color: 'var(--muted)' }}>{metadata.description}</p>
      ) : (
        <p className="mt-3 text-sm" style={{ color: 'var(--subtle)' }}>
          {loading ? 'Loading details...' : 'The creator has not added a description.'}
        </p>
      )}
      {hasLinks && (
        <div className="mt-4 flex flex-wrap gap-2">
          {metadata?.x && (
            <a href={metadata.x} target="_blank" rel="noopener noreferrer nofollow" className={linkClass} style={{ background: 'rgb(var(--tint) / 0.07)', border: '1px solid var(--border)' }}>
              <XMark /> X
            </a>
          )}
          {metadata?.telegram && (
            <a href={metadata.telegram} target="_blank" rel="noopener noreferrer nofollow" className={linkClass} style={{ background: 'rgb(var(--tint) / 0.07)', border: '1px solid var(--border)' }}>
              <Send className="size-4" /> Telegram
            </a>
          )}
          {metadata?.website && (
            <a href={metadata.website} target="_blank" rel="noopener noreferrer nofollow" className={linkClass} style={{ background: 'rgb(var(--tint) / 0.07)', border: '1px solid var(--border)' }}>
              <Globe className="size-4" /> Website
            </a>
          )}
        </div>
      )}
    </section>
  )
}
