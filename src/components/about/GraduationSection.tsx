import { CheckCircle2 } from 'lucide-react'
import { useCopy } from '@/i18n/useCopy'
import { Reveal, SectionHeading } from './Reveal'

export function GraduationSection() {
  const copy = useCopy().about.graduation
  return (
    <section className="mx-auto max-w-7xl px-4 py-16">
      <SectionHeading title={copy.title} body={copy.body} />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {copy.items.map((item, index) => (
          <Reveal key={item.title} delay={(index % 3) * 0.08}>
            <article className="glass-card h-full rounded-3xl p-5">
              <div className="mb-3 flex items-center gap-2">
                <CheckCircle2 className="size-5" style={{ color: 'var(--success)' }} />
                <span className="mono text-xs" style={{ color: 'var(--subtle)' }}>{String(index + 1).padStart(2, '0')}</span>
              </div>
              <h3 className="display text-lg font-bold">{item.title}</h3>
              <p className="mt-2 text-sm text-pretty" style={{ color: 'var(--muted)' }}>{item.body}</p>
            </article>
          </Reveal>
        ))}
      </div>
    </section>
  )
}
