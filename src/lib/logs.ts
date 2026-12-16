/**
 * Paged eth_getLogs scanning. Many RPC plans cap the block range of a log query (the QMS testnet RPC
 * currently allows 100 blocks). The cap is learned from the RPC's own error message and remembered, so a
 * plan upgrade is picked up automatically after one failed attempt.
 */
const DEFAULT_RANGE = 100n
let maxRange = DEFAULT_RANGE

const RANGE_LIMIT = /ranges over (\d+) blocks/i

function readRangeLimit(error: unknown): bigint | undefined {
  const parts: string[] = []
  let current: unknown = error
  for (let depth = 0; depth < 6 && current !== undefined && current !== null; depth += 1) {
    if (typeof current === 'object') {
      const { message, details, cause } = current as { message?: unknown; details?: unknown; cause?: unknown }
      if (typeof message === 'string') parts.push(message)
      if (typeof details === 'string') parts.push(details)
      current = cause
    } else {
      if (typeof current === 'string') parts.push(current)
      break
    }
  }
  const match = RANGE_LIMIT.exec(parts.join('\n'))
  return match?.[1] ? BigInt(match[1]) : undefined
}

function splitRanges(from: bigint, to: bigint, size: bigint): Array<[bigint, bigint]> {
  const ranges: Array<[bigint, bigint]> = []
  for (let start = from; start <= to; start += size) {
    const end = start + size - 1n
    ranges.push([start, end > to ? to : end])
  }
  return ranges
}

/** Runs `fetchChunk` over [from, to] in RPC-sized block ranges and returns the results in block order. */
export async function scanRanges<R>(
  from: bigint,
  to: bigint,
  fetchChunk: (from: bigint, to: bigint) => Promise<R>,
  concurrency = 8,
): Promise<R[]> {
  if (from > to) return []
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const ranges = splitRanges(from, to, maxRange)
      const results: R[] = []
      for (let i = 0; i < ranges.length; i += concurrency) {
        const batch = ranges.slice(i, i + concurrency)
        results.push(...(await Promise.all(batch.map(([start, end]) => fetchChunk(start, end)))))
      }
      return results
    } catch (error) {
      const limit = readRangeLimit(error)
      if (limit !== undefined && limit > 0n && limit < maxRange) {
        maxRange = limit
        continue
      }
      throw error
    }
  }
  throw new Error('Could not read logs from the RPC.')
}
