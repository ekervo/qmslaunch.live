import { useEffect, useRef } from 'react'
import { useReducedMotion } from 'framer-motion'
import { usePreferences } from '@/lib/preferences'

/**
 * Decorative background that visualises QMS's post-quantum finality signature: a lattice (the structure behind
 * ML-DSA) that a "signing wave" sweeps across, and columns of signature bytes. Canvas, pointer-events none,
 * paused when the tab is hidden and drawn once when the user prefers reduced motion.
 */

const SPACING = 64
const A1 = { x: SPACING, y: 0 }
const A2 = { x: SPACING / 2, y: (SPACING * Math.sqrt(3)) / 2 }
const HEX = '0123456789abcdef'

interface Wave {
  x: number
  y: number
  born: number
}

const randomByte = () => HEX[Math.floor(Math.random() * 16)] + HEX[Math.floor(Math.random() * 16)]

export function QuantumBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const reduceMotion = useReducedMotion()
  const { theme } = usePreferences()

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return
    const ctx = context

    const styles = getComputedStyle(document.documentElement)
    const tint = styles.getPropertyValue('--tint').trim().split(/\s+/).join(',') || '216,216,236'
    const accent = theme === 'dark' ? '240,221,72' : '150,126,0'
    const dark = theme === 'dark'

    const view = { width: 0, height: 0, nextWave: 0 }
    const frame = { id: 0 }
    const waves: Wave[] = []
    const columns: Array<{ x: number; speed: number; offset: number; bytes: string[] }> = []

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      view.width = window.innerWidth
      view.height = window.innerHeight
      const { width, height } = view
      canvas.width = Math.floor(width * ratio)
      canvas.height = Math.floor(height * ratio)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      columns.length = 0
      const start = width * 0.62
      for (let x = start; x < width - 16; x += 34) {
        columns.push({ x, speed: 10 + Math.random() * 18, offset: Math.random() * 600, bytes: Array.from({ length: 22 }, randomByte) })
      }
    }

    const draw = (time: number) => {
      const { width, height } = view
      ctx.clearRect(0, 0, width, height)
      const seconds = time / 1000

      if (seconds >= view.nextWave && waves.length < 3) {
        waves.push({ x: Math.random() * width, y: Math.random() * height * 0.8, born: seconds })
        view.nextWave = seconds + 3.2
      }
      while (waves.length > 0 && seconds - waves[0].born > 7) waves.shift()

      // lattice points and edges
      const cols = Math.ceil(width / SPACING) + 3
      const rows = Math.ceil(height / A2.y) + 2
      const energy = (px: number, py: number) => {
        let level = 0
        for (const wave of waves) {
          const radius = (seconds - wave.born) * 150
          const distance = Math.hypot(px - wave.x, py - wave.y)
          const band = Math.max(0, 1 - Math.abs(distance - radius) / 46)
          level = Math.max(level, band * Math.max(0, 1 - (seconds - wave.born) / 7))
        }
        return level
      }

      for (let row = -1; row < rows; row++) {
        for (let col = -row; col < cols; col++) {
          const px = col * A1.x + row * A2.x
          const py = col * A1.y + row * A2.y
          if (px < -SPACING || px > width + SPACING || py < -SPACING || py > height + SPACING) continue
          const e = energy(px, py)
          // edges to the +a1 and +a2 neighbours
          for (const basis of [A1, A2]) {
            const nx = px + basis.x
            const ny = py + basis.y
            const edge = Math.max(e, energy(nx, ny))
            ctx.strokeStyle = edge > 0.05 ? `rgba(${accent},${0.05 + edge * 0.42})` : `rgba(${tint},${dark ? 0.045 : 0.07})`
            ctx.lineWidth = edge > 0.05 ? 1.1 : 0.7
            ctx.beginPath()
            ctx.moveTo(px, py)
            ctx.lineTo(nx, ny)
            ctx.stroke()
          }
          ctx.fillStyle = e > 0.05 ? `rgba(${accent},${0.2 + e * 0.75})` : `rgba(${tint},${dark ? 0.2 : 0.28})`
          ctx.beginPath()
          ctx.arc(px, py, e > 0.05 ? 2 + e * 1.8 : 1.4, 0, Math.PI * 2)
          ctx.fill()
        }
      }

      // columns of signature bytes drifting upwards
      ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace'
      ctx.textAlign = 'left'
      for (const column of columns) {
        const travel = (seconds * column.speed + column.offset) % 18
        for (let index = 0; index < column.bytes.length; index++) {
          const y = height - ((index * 18 + travel) % (column.bytes.length * 18)) + 8
          if (y < -12 || y > height + 12) continue
          const fade = Math.min(1, Math.max(0, 1 - Math.abs(y - height * 0.45) / (height * 0.6)))
          const head = index === 0 ? 0.55 : 0
          ctx.fillStyle = head ? `rgba(${accent},${0.35 * fade + 0.1})` : `rgba(${tint},${(dark ? 0.2 : 0.3) * fade})`
          ctx.fillText(column.bytes[index], column.x, y)
        }
        if (Math.random() < 0.02) column.bytes[Math.floor(Math.random() * column.bytes.length)] = randomByte()
      }

      // caption
      ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace'
      ctx.textAlign = 'right'
      ctx.fillStyle = `rgba(${tint},${dark ? 0.32 : 0.42})`
      ctx.fillText('ML-DSA-44 + Ed25519  |  post-quantum finality', width - 20, height - 18)
    }

    const loop = (time: number) => {
      draw(time)
      frame.id = requestAnimationFrame(loop)
    }
    const onVisibility = () => {
      cancelAnimationFrame(frame.id)
      if (!document.hidden && !reduceMotion) frame.id = requestAnimationFrame(loop)
    }

    resize()
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', onVisibility)
    if (reduceMotion) {
      waves.push({ x: view.width * 0.7, y: view.height * 0.3, born: 0 })
      draw(2200)
    } else {
      frame.id = requestAnimationFrame(loop)
    }
    return () => {
      cancelAnimationFrame(frame.id)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [theme, reduceMotion])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10"
      style={{ maskImage: 'linear-gradient(180deg, #000 0%, #000 70%, transparent 100%)' }}
    />
  )
}
