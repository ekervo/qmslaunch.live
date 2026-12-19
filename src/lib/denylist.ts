import { DEFAULT_DEX_DENYLIST } from './dexDenylistDefaults'

/**
 * Application-level hiding of specific DEX pools: they disappear from the swap UI, DEX quotes and trade lists.
 * It cannot stop anyone from calling the router or the pair contract directly onchain.
 * Extra entries: NEXT_PUBLIC_DEX_DENYLIST (comma-separated token or pair addresses).
 */
const env = import.meta.env as Record<string, string | undefined>
const extra = (env.NEXT_PUBLIC_DEX_DENYLIST ?? env.VITE_DEX_DENYLIST ?? '')
  .split(',')
  .map((entry) => entry.trim().toLowerCase())
  .filter((entry) => /^0x[0-9a-f]{40}$/.test(entry))
const list = new Set([...DEFAULT_DEX_DENYLIST.map((entry) => entry.toLowerCase()), ...extra])

/** True when any of the given addresses (token or pair) is hidden. */
export function isDexHidden(...addresses: Array<string | null | undefined>): boolean {
  return addresses.some((entry) => Boolean(entry) && list.has((entry as string).toLowerCase()))
}
