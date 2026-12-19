import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAccount, usePublicClient } from 'wagmi'
import { getAbiItem } from 'viem'
import { LAUNCHPADS, QMS_CHAIN_ID } from '@/lib/chain'
import { launchpadAbi } from '@/lib/launchpadAbi'
import { scanRanges } from '@/lib/logs'
import { useLaunchpadFees, useTokenList } from './useTokens'

const MAX_LOOKBACK_BLOCKS = 60_000n
const tradeEvent = getAbiItem({ abi: launchpadAbi, name: 'Trade' })
const CREATOR_SHARE_BPS = 7000n
const BPS = 10_000n

interface Tally {
  /** Sum of the creator share (70%) of every trade fee, per token. */
  creator: bigint
  /** Sum of the platform share (30%) of every trade fee. */
  platform: bigint
  trades: number
}

/** Raw tallies kept between refreshes so each poll only reads new blocks. */
interface Scan {
  byToken: Map<string, Tally>
  byLaunchpad: Map<string, Tally>
  lastBlock: Map<string, bigint>
}

export interface FeeEarnings {
  /** Fees paid to this wallet as the creator of its tokens. */
  creator: { amount: bigint; trades: number; tokens: number }
  /** Fees paid to this wallet as a platform fee recipient. */
  platform: { amount: bigint; trades: number }
}

const empty = (): Tally => ({ creator: 0n, platform: 0n, trades: 0 })

/**
 * What the connected wallet has earned from trade fees so far. Fees are pushed to the wallet inside each trade,
 * so they never wait to be claimed; this adds them up from the Trade events (feeQms) of every launchpad.
 */
export function useFeeEarnings() {
  const { address } = useAccount()
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  const queryClient = useQueryClient()
  const { data: list } = useTokenList()
  const { data: fees } = useLaunchpadFees()
  const tokens = list?.tokens
  const key = ['fee-earnings-scan', LAUNCHPADS.map((entry) => entry.address).join()]

  const scan = useQuery({
    queryKey: key,
    enabled: Boolean(publicClient && tokens && tokens.length > 0),
    refetchInterval: 20_000,
    structuralSharing: false,
    queryFn: async (): Promise<Scan | undefined> => {
      if (!publicClient || !tokens) return undefined
      const previous = queryClient.getQueryData<Scan>(key)
      const head = await publicClient.getBlockNumber()
      const floor = head > MAX_LOOKBACK_BLOCKS ? head - MAX_LOOKBACK_BLOCKS : 0n
      const byToken = new Map(previous?.byToken ?? [])
      const byLaunchpad = new Map(previous?.byLaunchpad ?? [])
      const lastBlock = new Map(previous?.lastBlock ?? [])

      for (const entry of LAUNCHPADS) {
        const created = tokens.filter((info) => info.launchpad === entry.address)
        if (created.length === 0) continue
        const oldest = created.reduce((min, info) => (info.createdBlock < min ? info.createdBlock : min), head)
        const last = lastBlock.get(entry.address)
        const from = last === undefined ? (oldest > floor ? oldest : floor) : last + 1n
        if (from > head) continue
        const results = await scanRanges(from, head, (fromBlock, toBlock) =>
          publicClient.getLogs({ address: entry.address, event: tradeEvent, fromBlock, toBlock }),
        )
        const total = byLaunchpad.get(entry.address) ?? empty()
        for (const logs of results) {
          for (const log of logs) {
            const { token, feeQms } = log.args
            if (!token || feeQms === undefined) continue
            const creatorShare = (feeQms * CREATOR_SHARE_BPS) / BPS
            const platformShare = feeQms - creatorShare
            const tally = byToken.get(token.toLowerCase()) ?? empty()
            byToken.set(token.toLowerCase(), { creator: tally.creator + creatorShare, platform: tally.platform + platformShare, trades: tally.trades + 1 })
            total.creator += creatorShare
            total.platform += platformShare
            total.trades += 1
          }
        }
        byLaunchpad.set(entry.address, total)
        lastBlock.set(entry.address, head)
      }
      return { byToken, byLaunchpad, lastBlock }
    },
  })

  const data: FeeEarnings | undefined = (() => {
    if (!address || !scan.data || !tokens) return undefined
    const me = address.toLowerCase()
    const mine = tokens.filter((info) => info.creator.toLowerCase() === me)
    const creator = { amount: 0n, trades: 0, tokens: mine.length }
    for (const info of mine) {
      const tally = scan.data.byToken.get(info.token.toLowerCase())
      if (!tally) continue
      creator.amount += tally.creator
      creator.trades += tally.trades
    }
    const platform = { amount: 0n, trades: 0 }
    for (const entry of fees ?? []) {
      if (!entry.isRecipient) continue
      const tally = scan.data.byLaunchpad.get(entry.launchpad)
      if (!tally) continue
      platform.amount += tally.platform
      platform.trades += tally.trades
    }
    return { creator, platform }
  })()

  return { data, isLoading: scan.isLoading }
}
