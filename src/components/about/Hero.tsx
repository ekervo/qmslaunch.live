import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, Flame, Rocket, ShieldCheck, Sprout } from 'lucide-react'
import { useCopy } from '@/i18n/useCopy'
import { Link } from '@/lib/router'
import { LiveTicker } from './LiveTicker'

const CHIP_ICONS = [Rocket, Flame, Sprout]

export function Hero() {
  const copy = useCopy().about
  const reduce = useReducedMotion()

  return (
    <section className="relative isolate overflow-hidden">
      <div className="hero-glow absolute inset-0 -z-10" />
      <div className="grid-fade absolute inset-0 -z-10" />
      <div className="mx-auto max-w-7xl px-4 pb-10 pt-16 sm:pt-24">
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className="max-w-3xl"
        >
          <div
            className="mb-5 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent-hover)', border: '1px solid rgba(240,221,72,0.35)' }}
          >
            <ShieldCheck className="size-3.5" /> QMS Testnet 2
          </div>
          <h1 className="display text-5xl font-bold leading-[1.02] text-balance sm:text-7xl">{copy.heroTitle}</h1>
          <p className="mt-5 max-w-2xl text-lg text-pretty" style={{ color: 'var(--muted)' }}>{copy.heroBody}</p>

          <div className="mt-6 flex flex-wrap gap-2">
            {copy.chips.map((chip, index) => {
              const Icon = CHIP_ICONS[index] ?? Rocket
              return (
                <span key={chip} className="flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium" style={{ background: 'rgb(var(--tint) / 0.06)', border: '1px solid var(--border)' }}>
                  <Icon className="size-3.5" style={{ color: 'var(--accent-hover)' }} /> {chip}
                </span>
              )
            })}
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to="/create"
              className="flex min-h-12 items-center gap-2 rounded-2xl px-6 text-sm font-semibold transition-transform hover:scale-[1.03] active:scale-[0.98]"
              style={{ background: 'var(--accent)', color: 'var(--on-accent)', boxShadow: '0 10px 30px -8px rgba(240,221,72,0.8)' }}
            >
              {copy.ctaCreate} <ArrowRight className="size-4" />
            </Link>
            <Link
              to="/"
              className="flex min-h-12 items-center gap-2 rounded-2xl px-6 text-sm font-semibold"
              style={{ border: '1px solid var(--border)', background: 'rgb(var(--tint) / 0.05)' }}
            >
              {copy.ctaExplore}
            </Link>
          </div>
        </motion.div>

        <div className="mt-12">
          <LiveTicker />
        </div>
      </div>
    </section>
  )
}
