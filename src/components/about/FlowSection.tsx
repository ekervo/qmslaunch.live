import { Flame, Layers, Target } from 'lucide-react'
import { useCopy } from '@/i18n/useCopy'
import { CurveChart } from './CurveChart'
import { Reveal, SectionHeading } from './Reveal'
import { useDisplayParams } from './useDisplayParams'

const ICONS = [Target, Layers, Flame]

export function FlowSection() {
  const copy = useCopy().about.flow
  const { targetText } = useDisplayParams()
  return (
    <section className="mx-auto max-w-7xl px-4 py-16">
      <SectionHeading title={copy.title} body={copy.body} />
      <div className="grid items-center gap-8 lg:grid-cols-2">
        <ul className="space-y-3">
          {copy.bullets.map((bullet, index) => {
            const Icon = ICONS[index] ?? Target
            return (
              <Reveal key={bullet.label} delay={index * 0.08}>
                <li className="glass-card flex gap-4 rounded-2xl p-4">
                  <div className="flex size-11 shrink-0 items-center justify-center rounded-xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent-hover)' }}>
                    <Icon className="size-5" />
                  </div>
                  <div>
                    <div className="font-semibold">{bullet.label}</div>
                    <p className="mt-0.5 text-sm text-pretty" style={{ color: 'var(--muted)' }}>
                      {bullet.text.replace('{target}', targetText)}
                    </p>
                  </div>
                </li>
              </Reveal>
            )
          })}
        </ul>
        <Reveal delay={0.1}>
          <div className="animate-float">
            <CurveChart />
          </div>
        </Reveal>
      </div>
    </section>
  )
}
