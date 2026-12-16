import { useState } from 'react'
import { ArrowRight, Plus } from 'lucide-react'
import { useCopy } from '@/i18n/useCopy'
import { Link } from '@/lib/router'
import { Reveal } from './Reveal'

/** Compact flat FAQ. The full list lives in the docs. */
export function FaqSection() {
  const copy = useCopy().about
  const [open, setOpen] = useState<number | undefined>()
  return (
    <section className="mx-auto max-w-5xl px-4">
      <div className="grid gap-8 py-14 md:grid-cols-2" style={{ borderTop: '1px solid var(--border)' }}>
        <Reveal>
          <h2 className="display text-5xl sm:text-6xl">{copy.faqTitle}</h2>
        </Reveal>
        <Reveal delay={0.1}>
          <div style={{ borderTop: '1px solid var(--border)' }}>
            {copy.faq.map((item, index) => {
              const expanded = open === index
              return (
                <div key={item.q} style={{ borderBottom: '1px solid var(--border)' }}>
                  <h3>
                    <button
                      onClick={() => setOpen(expanded ? undefined : index)}
                      aria-expanded={expanded}
                      aria-controls={`faq-${index}`}
                      className="flex min-h-14 w-full items-center justify-between gap-4 text-left text-[15px]"
                    >
                      <span>{item.q}</span>
                      <Plus className="size-4 shrink-0 transition-transform duration-300" strokeWidth={1.5} style={{ transform: expanded ? 'rotate(45deg)' : 'none' }} />
                    </button>
                  </h3>
                  <div id={`faq-${index}`} role="region" className="grid transition-[grid-template-rows] duration-300 ease-out" style={{ gridTemplateRows: expanded ? '1fr' : '0fr' }}>
                    <div className="overflow-hidden">
                      <p className="pb-5 pr-8 text-sm leading-relaxed text-pretty" style={{ color: 'var(--muted)' }}>{item.a}</p>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
          <Link to="/docs/faq" className="mt-5 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold underline underline-offset-4">
            {copy.faqMore} <ArrowRight className="size-4" />
          </Link>
        </Reveal>
      </div>
    </section>
  )
}
