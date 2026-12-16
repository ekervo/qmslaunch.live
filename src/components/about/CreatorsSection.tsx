import { Coins } from 'lucide-react'
import { useCopy } from '@/i18n/useCopy'
import { Reveal, SectionHeading } from './Reveal'

export function CreatorsSection() {
  const copy = useCopy().about.creators
  return (
    <section className="mx-auto max-w-7xl px-4 py-16">
      <div
        className="relative overflow-hidden rounded-[2rem] p-6 sm:p-10"
        style={{
          background: 'radial-gradient(620px 420px at 85% 30%, rgba(240,221,72,0.28), transparent 65%), var(--surface)',
          border: '1px solid var(--border)',
        }}
      >
        <SectionHeading title={copy.title} body={copy.body} />
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <ul className="space-y-3">
            {copy.points.map((point, index) => (
              <Reveal key={point} delay={index * 0.07}>
                <li className="flex gap-3 text-pretty">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: 'var(--accent)', boxShadow: '0 0 10px var(--accent)' }} />
                  <span style={{ color: 'var(--ink-2)' }}>{point}</span>
                </li>
              </Reveal>
            ))}
          </ul>
          <Reveal delay={0.1}>
            <div className="rounded-3xl p-5 glass-inner">
              <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--accent-hover)' }}>
                <Coins className="size-4" /> {copy.exampleTitle}
              </div>
              <p className="mt-2 text-pretty" style={{ color: 'var(--ink-2)' }}>{copy.example}</p>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  )
}
