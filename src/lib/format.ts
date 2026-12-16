import { formatEther, parseEther } from 'viem'

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

/** Format a native QMS amount (18 decimals), trimming trailing zeros. */
export function formatQms(wei: bigint, maxFractionDigits = 4): string {
  const value = Number(formatEther(wei))
  if (value === 0) return '0'
  if (value < 10 ** -maxFractionDigits) return `<${(10 ** -maxFractionDigits).toFixed(maxFractionDigits)}`
  return value.toLocaleString('en-US', { maximumFractionDigits: maxFractionDigits })
}

/** Format a token amount (18 decimals) compactly (1.25M, 340K, 12.5). */
export function formatTokens(wei: bigint): string {
  const value = Number(formatEther(wei))
  if (value === 0) return '0'
  return new Intl.NumberFormat('en-US', {
    notation: value >= 10_000 ? 'compact' : 'standard',
    maximumFractionDigits: value >= 10_000 ? 2 : value >= 1 ? 2 : 6,
  }).format(value)
}

const SUBSCRIPT_DIGITS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉']

/** Format a small number with a subscript zero count: 0.00000232 becomes 0.0₅232. */
export function formatSmall(value: number, significant = 4): string {
  if (!Number.isFinite(value) || value === 0) return '0'
  if (value >= 0.001) return value.toLocaleString('en-US', { maximumSignificantDigits: significant, maximumFractionDigits: 12 })
  const fixed = value.toFixed(30)
  const decimals = fixed.split('.')[1] ?? ''
  const zeros = decimals.length - decimals.replace(/^0+/, '').length
  const digits = decimals.replace(/^0+/, '').slice(0, significant).replace(/0+$/, '') || '0'
  const subscript = String(zeros)
    .split('')
    .map((digit) => SUBSCRIPT_DIGITS[Number(digit)])
    .join('')
  return `0.0${subscript}${digits}`
}

/** Price in QMS per token (input is QMS wei per whole token). */
export function formatPrice(qmsWeiPerToken: bigint): string {
  return formatSmall(Number(formatEther(qmsWeiPerToken)))
}

/** 23.3K, 1.2M style compact number for chart axes and cards. */
export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '0'
  const abs = Math.abs(value)
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`
  if (abs >= 1e4) return `${(value / 1e3).toFixed(1)}K`
  if (abs >= 1) return value.toLocaleString('en-US', { maximumFractionDigits: 3 })
  return formatSmall(value)
}

export function formatBps(bps: number | bigint): string {
  return `${(Number(bps) / 100).toFixed(2)}%`
}

/** Parse a decimal user input into 18-decimals wei, or undefined when empty or invalid. */
export function parseInputAmount(input: string): bigint | undefined {
  if (!input || input === '.') return undefined
  try {
    const value = parseEther(input)
    return value > 0n ? value : undefined
  } catch {
    return undefined
  }
}

/** Keep only a valid decimal number (up to 18 fraction digits) while typing. */
export function sanitizeDecimal(value: string): string | undefined {
  if (value === '') return ''
  return /^\d*\.?\d{0,18}$/.test(value) ? value : undefined
}

/** minimum amount after applying slippage given in basis points. */
export function applySlippage(amount: bigint, slippageBps: number): bigint {
  return (amount * BigInt(10_000 - slippageBps)) / 10_000n
}

/** Deterministic hue for a token avatar from its address. */
export function avatarHue(address: string): number {
  let hash = 0
  for (let i = 2; i < address.length; i++) hash = (hash * 31 + address.charCodeAt(i)) % 360
  return hash
}

export function timeAgo(timestampSeconds: number, nowMs: number): string {
  const seconds = Math.max(0, Math.floor(nowMs / 1000 - timestampSeconds))
  if (seconds < 60) return `${seconds}s ago`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86_400)}d ago`
}
