import { ArrowRight } from 'lucide-react'
import { useCopy } from '@/i18n/useCopy'
import { Link } from '@/lib/router'
import { Reveal } from './Reveal'

const rule = { borderTop: '1px solid var(--border)' }

/** Large editorial section: big headline on the left, short copy and links on the right. */
export function CourtyardSections() {
  const copy = useCopy().about.courtyard
  const linkClass = 'inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold underline underline-offset-4'
  return (
    <section className="mx-auto max-w-5xl px-4">
      <div className="grid items-start gap-8 py-14 md:grid-cols-2" style={rule}>
        <Reveal>
          <h2 className="display text-5xl text-balance sm:text-6xl">{copy.tradeTitle}</h2>
        </Reveal>
        <Reveal delay={0.1}>
          <p className="max-w-sm text-sm leading-relaxed text-pretty" style={{ color: 'var(--muted)' }}>{copy.tradeBody}</p>
          <div className="mt-4 flex flex-wrap gap-x-6">
            <Link to="/" className={linkClass}>
              {copy.tradeExplore} <ArrowRight className="size-4" />
            </Link>
            <Link to="/qwap" className={linkClass}>
              {copy.tradeSwap} <ArrowRight className="size-4" />
            </Link>
          </div>
        </Reveal>
      </div>
    </section>
  )
}
