import { formatEther, type Address } from 'viem'
import { launchpadAbi } from '../../src/lib/launchpadAbi.js'
import { CHAIN_ID, LAUNCHPADS, LAUNCHPAD_ADDRESS, getClient } from './config.js'

const MAX_TOKENS = 200
const TOTAL_SUPPLY_TOKENS = 1_000_000_000n
const CACHE_MS = 5_000

export interface TokenRecord {
  /** The launchpad contract that created this token, and its version (1 = immutable V1, 2 = pair created at graduation). */
  launchpad: Address
  launchpadVersion: 1 | 2
  address: Address
  name: string
  symbol: string
  creator: Address
  createdAt: number
  createdBlock: string
  graduated: boolean
  graduatedBlock: string | null
  pair: Address
  realQms: string
  graduationTarget: string
  /** 0 to 1, how full the bonding curve is. */
  progress: number
  priceQms: string
  marketCapQms: string
  curveTokensRemaining: string
}

let cache: { at: number; tokens: TokenRecord[] } | undefined
let inflight: Promise<TokenRecord[]> | undefined

async function loadFrom(launchpad: Address, version: 1 | 2): Promise<TokenRecord[]> {
  const client = getClient()
  const length = await client.readContract({ address: launchpad, abi: launchpadAbi, functionName: 'allTokensLength' })
  if (length === 0n) return []
  const count = length > BigInt(MAX_TOKENS) ? BigInt(MAX_TOKENS) : length
  const addresses = await client.readContract({ address: launchpad, abi: launchpadAbi, functionName: 'getTokens', args: [length - count, count] })
  const infos = await Promise.all(
    addresses.map((token) => client.readContract({ address: launchpad, abi: launchpadAbi, functionName: 'getTokenInfo', args: [token] })),
  )
  return infos.map((info): TokenRecord => {
    const price = info.virtualTokens === 0n ? 0n : (info.virtualQms * 10n ** 18n) / info.virtualTokens
    const target = info.graduationTargetAtCreate
    const progress = info.graduated ? 1 : target === 0n ? 0 : Math.min(1, Number((info.realQms * 10_000n) / target) / 10_000)
    return {
      launchpad,
      launchpadVersion: version,
      address: info.token,
      name: info.name,
      symbol: info.symbol,
      creator: info.creator,
      createdAt: Number(info.createdAt),
      createdBlock: info.createdBlock.toString(),
      graduated: info.graduated,
      graduatedBlock: info.graduated ? info.graduatedBlock.toString() : null,
      pair: info.pair,
      realQms: formatEther(info.realQms),
      graduationTarget: formatEther(target),
      progress,
      priceQms: formatEther(price),
      marketCapQms: formatEther(price * TOTAL_SUPPLY_TOKENS),
      curveTokensRemaining: formatEther(info.curveTokensRemaining),
    }
  })
}

async function load(): Promise<TokenRecord[]> {
  // A launchpad that fails to answer must not hide the others.
  const lists = await Promise.all(LAUNCHPADS.map((entry) => loadFrom(entry.address, entry.version).catch(() => [] as TokenRecord[])))
  return lists.flat().sort((a, b) => b.createdAt - a.createdAt)
}

/** Newest-first launches (up to 200), cached in memory for a few seconds. */
export async function readTokens(): Promise<TokenRecord[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.tokens
  inflight ??= load()
    .then((tokens) => {
      cache = { at: Date.now(), tokens }
      return tokens
    })
    .finally(() => {
      inflight = undefined
    })
  return inflight
}

export const launchpadInfo = () => ({ chainId: CHAIN_ID, launchpad: LAUNCHPAD_ADDRESS })

export type LaunchInfoRecord = Awaited<ReturnType<typeof readLaunchOn>>

async function readLaunchOn(launchpad: Address, token: Address) {
  return getClient().readContract({ address: launchpad, abi: launchpadAbi, functionName: 'getTokenInfo', args: [token] })
}

/** The launchpad record of a token plus the launchpad (and version) that owns it; V2 is tried first. */
export async function findLaunch(token: Address) {
  for (const entry of LAUNCHPADS) {
    try {
      const info = await readLaunchOn(entry.address, token)
      if (info.token !== '0x0000000000000000000000000000000000000000') return { ...info, launchpad: entry.address, version: entry.version }
    } catch {
      // unknown to this launchpad: try the next one
    }
  }
  return undefined
}
