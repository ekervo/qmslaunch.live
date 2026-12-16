import type { ReactNode } from 'react'
import { motion, useReducedMotion } from 'framer-motion'

interface RevealProps {
  children: ReactNode
  delay?: number
  className?: string
}

/** Fades and lifts its children into view the first time they scroll on screen. */
export function Reveal({ children, delay = 0, className }: RevealProps) {
  const reduce = useReducedMotion()
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-80px' }}
      transition={{ duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  )
}

export function SectionHeading({ title, body }: { title: string; body?: string }) {
  return (
    <Reveal className="mb-8 max-w-2xl">
      <h2 className="display text-3xl font-bold text-balance sm:text-4xl">{title}</h2>
      {body && (
        <p className="mt-3 text-pretty" style={{ color: 'var(--muted)' }}>
          {body}
        </p>
      )}
    </Reveal>
  )
}
