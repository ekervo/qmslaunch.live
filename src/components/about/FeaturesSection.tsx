import { Coins, LineChart, Rocket, ShieldCheck, Timer, Waypoints } from 'lucide-react'
import { useCopy } from '@/i18n/useCopy'
import { Reveal, SectionHeading } from './Reveal'

const ICONS = [Rocket, LineChart, Waypoints, Timer, Coins, ShieldCheck]

export function FeaturesSection() {
  const copy = useCopy().about
  return (
    <section className="mx-auto max-w-7xl px-4 py-16">
      <SectionHeading title={copy.featuresTitle} body={copy.featuresBody} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {copy.features.map((feature, index) => {
          const Icon = ICONS[index] ?? Rocket
          return (
            <Reveal key={feature.title} delay={(index % 3) * 0.08}>
              <article
                className="group relative h-full overflow-hidden rounded-3xl p-5 transition-transform duration-300 hover:-translate-y-1"
                style={{
                  background: 'radial-gradient(420px 180px at 0% 0%, rgba(240,221,72,0.18), transparent 70%), var(--surface)',
                  border: '1px solid var(--border)',
                }}
              >
                <div className="mb-4 flex size-11 items-center justify-center rounded-xl transition-transform duration-300 group-hover:scale-110" style={{ background: 'var(--accent-soft)', color: 'var(--accent-hover)' }}>
                  <Icon className="size-5" />
                </div>
                <h3 className="display text-xl font-bold">{feature.title}</h3>
                <p className="mt-2 text-sm text-pretty" style={{ color: 'var(--muted)' }}>{feature.body}</p>
              </article>
            </Reveal>
          )
        })}
      </div>
    </section>
  )
}
