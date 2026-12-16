import { useEffect, useRef, useState } from 'react'
import { animate, useInView, useReducedMotion } from 'framer-motion'

interface CountUpProps {
  value: number
  decimals?: number
}

/** Counts from 0 to `value` once it scrolls into view. */
export function CountUp({ value, decimals = 0 }: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true })
  const reduce = useReducedMotion()
  const [shown, setShown] = useState(0)

  useEffect(() => {
    if (!inView || reduce) return
    const controls = animate(0, value, { duration: 1.2, ease: 'easeOut', onUpdate: setShown })
    return () => controls.stop()
  }, [inView, reduce, value])

  const display = reduce ? value : shown
  return (
    <span ref={ref} className="tabular-nums">
      {display.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
    </span>
  )
}
