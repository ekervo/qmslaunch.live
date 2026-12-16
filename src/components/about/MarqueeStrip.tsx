import { useCopy } from '@/i18n/useCopy'

/** Large outlined brand text that scrolls slowly, like the strip on vorda.io/about. */
export function MarqueeStrip() {
  const copy = useCopy().about
  const line = Array.from({ length: 8 }, () => copy.marquee).join(' ')
  return (
    <div className="marquee-pause overflow-hidden py-10" aria-hidden="true" style={{ borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
      <div className="animate-marquee flex w-max whitespace-nowrap">
        {[line, line].map((text, index) => (
          <span
            key={index}
            className="display pr-8 text-6xl font-bold sm:text-8xl"
            style={{ color: 'transparent', WebkitTextStroke: '1.5px rgb(var(--tint) / 0.28)' }}
          >
            {text}
          </span>
        ))}
      </div>
    </div>
  )
}
