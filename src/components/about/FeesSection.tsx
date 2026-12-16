import { useState } from 'react'
import { useCopy } from '@/i18n/useCopy'
import { CountUp } from './CountUp'
import { Reveal, SectionHeading } from './Reveal'
import { useDisplayParams } from './useDisplayParams'

/** Same schedule as the contract: 10.00% at t=0 falling 0.15% per second to 1.00% at 60s. */
function feeBpsAtSecond(second: number): number {
  return second >= 60 ? 100 : 1000 - second * 15
}

export function FeesSection() {
  const copy = useCopy().about.fees
  const { feeText } = useDisplayParams()
  const [size, setSize] = useState(100)
  const [second, setSecond] = useState(0)

  const bps = feeBpsAtSecond(second)
  const total = (size * bps) / 10_000
  const creator = total * 0.7
  const platform = total * 0.3
  const locale = 'en-US'
  const money = (value: number) => value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 4 })
  const inWindow = second < 60

  return (
    <section className="mx-auto max-w-7xl px-4 py-16">
      <SectionHeading title={copy.title} body={copy.body} />

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { value: 70, suffix: '%', label: copy.creator },
          { value: 30, suffix: '%', label: copy.platform },
          { value: 1, suffix: '%', label: copy.standard },
        ].map((stat, index) => (
          <Reveal key={stat.label} delay={index * 0.08}>
            <div className="glass-card rounded-3xl p-5">
              <div className="display text-5xl font-bold" style={{ color: 'var(--accent-hover)' }}>
                <CountUp value={stat.value} />
                {stat.suffix}
              </div>
              <div className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>{stat.label}</div>
            </div>
          </Reveal>
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Reveal>
          <div className="glass-card h-full rounded-3xl p-6">
            <h3 className="display text-xl font-bold">{copy.calcTitle}</h3>

            <div className="mt-5 space-y-5">
              <label className="block">
                <div className="mb-2 flex justify-between text-sm">
                  <span style={{ color: 'var(--muted)' }}>{copy.trade}</span>
                  <span className="font-semibold tabular-nums">{size.toLocaleString(locale)} QMS</span>
                </div>
                <input type="range" min={1} max={1000} step={1} value={size} onChange={(event) => setSize(Number(event.target.value))} className="w-full accent-[#d9c52a]" />
              </label>
              <label className="block">
                <div className="mb-2 flex justify-between text-sm">
                  <span style={{ color: 'var(--muted)' }}>{copy.second}</span>
                  <span className="font-semibold tabular-nums">{second}s</span>
                </div>
                <input type="range" min={0} max={90} step={1} value={second} onChange={(event) => setSecond(Number(event.target.value))} className="w-full accent-[#d9c52a]" />
              </label>
            </div>

            <dl className="mt-6 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-2xl p-4 glass-inner">
                <dt className="label-caps">{copy.feeRate}</dt>
                <dd className="display mt-1 text-3xl font-bold tabular-nums">{(bps / 100).toFixed(2)}%</dd>
                <div className="mt-1 text-xs" style={{ color: inWindow ? 'var(--warn)' : 'var(--success)' }}>
                  {inWindow ? copy.window : copy.standard}
                </div>
              </div>
              <div className="rounded-2xl p-4 glass-inner">
                <dt className="label-caps">{copy.feeTotal}</dt>
                <dd className="display mt-1 text-3xl font-bold tabular-nums">{money(total)}</dd>
                <div className="mt-1 text-xs" style={{ color: 'var(--subtle)' }}>QMS</div>
              </div>
            </dl>

            <div className="mt-4 flex h-3 overflow-hidden rounded-full" style={{ background: 'rgb(var(--tint) / 0.08)' }} role="img" aria-label={`${copy.creator} / ${copy.platform}`}>
              <div className="h-full origin-left transition-transform duration-300" style={{ width: '70%', background: 'var(--accent)' }} />
              <div className="h-full" style={{ width: '30%', background: 'var(--success)' }} />
            </div>
            <div className="mt-3 flex justify-between text-sm tabular-nums">
              <span><span className="font-semibold" style={{ color: 'var(--accent-hover)' }}>{money(creator)}</span> QMS · {copy.creator}</span>
              <span><span className="font-semibold" style={{ color: 'var(--success)' }}>{money(platform)}</span> QMS · {copy.platform}</span>
            </div>
            <p className="mt-4 text-xs text-pretty" style={{ color: 'var(--subtle)' }}>{copy.calcNote}</p>
          </div>
        </Reveal>

        <Reveal delay={0.1}>
          <div className="glass-card h-full rounded-3xl p-6">
            <h3 className="display text-xl font-bold">{copy.scheduleTitle}</h3>
            <ol className="mt-4 space-y-2">
              {copy.schedule.map((row, index) => (
                <li key={row.time} className="flex items-center gap-3 text-sm">
                  <span className="mono w-12 shrink-0" style={{ color: 'var(--subtle)' }}>{row.time}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full" style={{ background: 'rgb(var(--tint) / 0.08)' }}>
                    <div className="h-full origin-left rounded-full" style={{ width: '100%', transform: `scaleX(${(10 - index * 2.25) / 10})`, background: 'var(--accent)' }} />
                  </div>
                  <span className="w-14 shrink-0 text-right font-semibold tabular-nums">{row.fee}</span>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-sm text-pretty" style={{ color: 'var(--muted)' }}>{copy.scheduleBody}</p>
            <p className="mt-4 rounded-2xl p-4 text-sm text-pretty glass-inner" style={{ color: 'var(--ink-2)' }}>
              {copy.creation.replace('{fee}', feeText)}
            </p>
          </div>
        </Reveal>
      </div>
    </section>
  )
}
