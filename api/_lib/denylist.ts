import { DEFAULT_DEX_DENYLIST } from '../../src/lib/dexDenylistDefaults.js'

/**
 * Application-level hiding of specific DEX pools. It only removes them from this API and the UI; it cannot stop
 * anyone from calling the router or the pair contract directly on chain.
 * Extra entries: DEX_DENYLIST or NEXT_PUBLIC_DEX_DENYLIST (comma-separated token or pair addresses).
 */
function build(): Set<string> {
  const extra = [process.env.DEX_DENYLIST, process.env.NEXT_PUBLIC_DEX_DENYLIST, process.env.VITE_DEX_DENYLIST]
    .flatMap((value) => (value ?? '').split(','))
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => /^0x[0-9a-f]{40}$/.test(entry))
  return new Set([...DEFAULT_DEX_DENYLIST.map((entry) => entry.toLowerCase()), ...extra])
}

/** True when any of the given addresses (token, pair, either side of a pair) is on the denylist. */
export function isDexHidden(...addresses: Array<string | null | undefined>): boolean {
  const list = build()
  return addresses.some((entry) => Boolean(entry) && list.has((entry as string).toLowerCase()))
}
