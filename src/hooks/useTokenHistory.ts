import { useQuery, useQueryClient } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { erc20Abi, getAbiItem, type Address, type Hex } from 'viem'
import { QMS_CHAIN_ID } from '@/lib/chain'
import { isDexHidden } from '@/lib/denylist'
import { launchpadAbi } from '@/lib/launchpadAbi'
import { pairAbi } from '@/lib/dexAbi'
import { scanRanges } from '@/lib/logs'
import type { TokenInfo } from './useTokens'

/** Older tokens are read from this many blocks back at most (the RPC pages logs in small ranges). */
const MAX_LOOKBACK_BLOCKS = 40_000n
const MAX_TIMESTAMP_LOOKUPS = 600

const tradeEvent = getAbiItem({ abi: launchpadAbi, name: 'Trade' })
const transferEvent = getAbiItem({ abi: erc20Abi, name: 'Transfer' })
const swapEvent = getAbiItem({ abi: pairAbi, name: 'Swap' })
const ZERO = '0x0000000000000000000000000000000000000000'

export interface TradeRow {
  id: string
  source: 'curve' | 'dex'
  isBuy: boolean
  trader: Address
  /** Gross QMS paid (buy) or received before fees (sell). */
  qms: bigint
  tokens: bigint
  /** QMS wei per whole token. */
  price: bigint
  time: number
  hash: Hex
  block: bigint
}

export interface HistoryData {
  trades: TradeRow[]
  /** Token balances by lowercase address, built from Transfer logs. */
  balances: Map<string, bigint>
  blockTimes: Map<string, number>
  lastBlock: bigint
  fromBlock: bigint
  /** True when the token is older than the lookback, so early trades and balances may be missing. */
  partial: boolean
}

const priceOf = (qms: bigint, tokens: bigint) => (tokens === 0n ? 0n : (qms * 10n ** 18n) / tokens)

/**
 * Full trade history, DEX swaps and holder balances for one token. Logs are read from the exact block
 * the token was created in (and the pair from its graduation block), then only new blocks on refresh.
 */
export function useTokenHistory(info: TokenInfo | undefined, dexPair?: Address) {
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  const queryClient = useQueryClient()
  const key = ['token-history', info?.launchpad, info?.token, dexPair ?? null]

  return useQuery({
    queryKey: key,
    enabled: Boolean(publicClient && info),
    refetchInterval: 8_000,
    structuralSharing: false,
    queryFn: async (): Promise<HistoryData | undefined> => {
      if (!publicClient || !info) return undefined
      const launchpad = info.launchpad
      const previous = queryClient.getQueryData<HistoryData>(key)
      const head = await publicClient.getBlockNumber()
      const earliest = head > MAX_LOOKBACK_BLOCKS ? head - MAX_LOOKBACK_BLOCKS : 0n
      const start = previous ? previous.lastBlock + 1n : info.createdBlock > earliest ? info.createdBlock : earliest
      if (start > head) return previous

      const trades = [...(previous?.trades ?? [])]
      const balances = new Map(previous?.balances ?? [])
      const blockTimes = new Map(previous?.blockTimes ?? [])
      const fetchTrades = (from: bigint, to: bigint) =>
        publicClient.getLogs({ address: launchpad, event: tradeEvent, args: { token: info.token }, fromBlock: from, toBlock: to })
      const fetchTransfers = (from: bigint, to: bigint) =>
        publicClient.getLogs({ address: info.token, event: transferEvent, fromBlock: from, toBlock: to })
      // Swaps come from the legacy pair (once graduated) and from the new DEX pair when the token has one.
      const swapPairs: Address[] = []
      // A hidden (denylisted) pool never appears in the public trade list.
      if (info.graduated && !isDexHidden(info.token, info.pair)) swapPairs.push(info.pair)
      if (dexPair && !swapPairs.includes(dexPair)) swapPairs.push(dexPair)
      const fetchSwaps = async (from: bigint, to: bigint) => {
        const batches = await Promise.all(
          swapPairs.map(async (pair) => {
            const swapFrom = pair === info.pair && info.graduatedBlock > 0n && info.graduatedBlock > from ? info.graduatedBlock : from
            if (swapFrom > to) return []
            const logs = await publicClient.getLogs({ address: pair, event: swapEvent, fromBlock: swapFrom, toBlock: to })
            return logs.map((log) => ({ log, pair }))
          }),
        )
        return batches.flat()
      }

      const dexLogs: Array<{ log: Awaited<ReturnType<typeof fetchSwaps>>[number]['log']; pair: Address; transfers: Awaited<ReturnType<typeof fetchTransfers>> }> = []
      const results = await scanRanges(start, head, async (from, to) => {
        const [curve, transfers, swaps] = await Promise.all([fetchTrades(from, to), fetchTransfers(from, to), fetchSwaps(from, to)])
        return { curve, transfers, swaps }
      })
      {
        for (const { curve, transfers, swaps } of results) {
          for (const log of transfers) {
            const { from, to, value } = log.args
            if (from === undefined || to === undefined || value === undefined) continue
            if (from !== ZERO) balances.set(from.toLowerCase(), (balances.get(from.toLowerCase()) ?? 0n) - value)
            balances.set(to.toLowerCase(), (balances.get(to.toLowerCase()) ?? 0n) + value)
          }
          for (const log of curve) {
            const { trader, isBuy, qmsAmount, tokenAmount, virtualQms, virtualTokens, timestamp } = log.args
            if (trader === undefined || isBuy === undefined || qmsAmount === undefined || tokenAmount === undefined) continue
            if (virtualQms === undefined || virtualTokens === undefined || timestamp === undefined) continue
            trades.push({
              id: `${log.transactionHash}-${log.logIndex}`,
              source: 'curve',
              isBuy,
              trader,
              qms: qmsAmount,
              tokens: tokenAmount,
              price: priceOf(virtualQms, virtualTokens),
              time: Number(timestamp),
              hash: log.transactionHash,
              block: log.blockNumber,
            })
          }
          for (const entry of swaps) dexLogs.push({ log: entry.log, pair: entry.pair, transfers })
        }
      }

      if (dexLogs.length > 0) {
        const zeroByPair = new Map<string, boolean>()
        for (const pair of swapPairs) {
          const token0 = await publicClient.readContract({ address: pair, abi: pairAbi, functionName: 'token0' })
          zeroByPair.set(pair.toLowerCase(), token0.toLowerCase() === info.token.toLowerCase())
        }
        const wanted = [...new Set(dexLogs.map(({ log }) => log.blockNumber))].filter((block) => !blockTimes.has(block.toString()))
        const lookups = wanted.slice(-MAX_TIMESTAMP_LOOKUPS)
        for (let i = 0; i < lookups.length; i += 40) {
          const blocks = await Promise.all(lookups.slice(i, i + 40).map((blockNumber) => publicClient.getBlock({ blockNumber })))
          for (const block of blocks) blockTimes.set(block.number.toString(), Number(block.timestamp))
        }
        const headBlock = await publicClient.getBlock({ blockNumber: head })
        const startBlock = info.createdBlock
        const startTime = Number(info.createdAt)
        const span = Number(head - startBlock) || 1
        const estimate = (block: bigint) => Math.round(startTime + ((Number(headBlock.timestamp) - startTime) * Number(block - startBlock)) / span)

        for (const { log, pair, transfers } of dexLogs) {
          const tokenIsZero = zeroByPair.get(pair.toLowerCase()) ?? false
          const { amount0In, amount1In, amount0Out, amount1Out, to, sender } = log.args
          if (amount0In === undefined || amount1In === undefined || amount0Out === undefined || amount1Out === undefined) continue
          const tokenIn = tokenIsZero ? amount0In : amount1In
          const tokenOut = tokenIsZero ? amount0Out : amount1Out
          const qmsIn = tokenIsZero ? amount1In : amount0In
          const qmsOut = tokenIsZero ? amount1Out : amount0Out
          const isBuy = tokenOut > 0n
          const qms = isBuy ? qmsIn : qmsOut
          const tokens = isBuy ? tokenOut : tokenIn
          if (qms === 0n || tokens === 0n) continue
          const sameTx = transfers.filter((entry) => entry.transactionHash === log.transactionHash)
          const trader =
            (isBuy
              ? sameTx.find((entry) => entry.args.from?.toLowerCase() === pair.toLowerCase())?.args.to
              : sameTx.find((entry) => entry.args.to?.toLowerCase() === pair.toLowerCase())?.args.from) ??
            (isBuy ? to : sender) ??
            ZERO
          trades.push({
            id: `${log.transactionHash}-${log.logIndex}`,
            source: 'dex',
            isBuy,
            trader,
            qms,
            tokens,
            price: priceOf(qms, tokens),
            time: blockTimes.get(log.blockNumber.toString()) ?? estimate(log.blockNumber),
            hash: log.transactionHash,
            block: log.blockNumber,
          })
        }
      }

      trades.sort((a, b) => a.time - b.time || Number(a.block - b.block))
      const fromBlock = previous?.fromBlock ?? start
      return { trades, balances, blockTimes, lastBlock: head, fromBlock, partial: fromBlock > info.createdBlock }
    },
  })
}
