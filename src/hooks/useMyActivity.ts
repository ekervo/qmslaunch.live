import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAccount, usePublicClient } from 'wagmi'
import { erc20Abi, getAbiItem, type Address, type Hex } from 'viem'
import { LAUNCHPAD_ADDRESSES, QMS_CHAIN_ID } from '@/lib/chain'
import { launchpadAbi } from '@/lib/launchpadAbi'
import { scanRanges } from '@/lib/logs'
import { useTokenList, type TokenInfo } from './useTokens'

const MAX_LOOKBACK_BLOCKS = 40_000n
const tradeEvent = getAbiItem({ abi: launchpadAbi, name: 'Trade' })

export interface MyTrade {
  id: string
  token: Address
  isBuy: boolean
  /** Gross QMS paid (buy) or received before fees (sell). */
  qms: bigint
  fee: bigint
  tokens: bigint
  /** QMS wei per whole token. */
  price: bigint
  time: number
  hash: Hex
}

export interface MyTradesData {
  trades: MyTrade[]
  lastBlock: bigint
}

export interface Holding {
  info: TokenInfo
  balance: bigint
}

/** Token balances of the connected wallet for every launched token. */
export function useMyHoldings() {
  const { address } = useAccount()
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  const { data: list } = useTokenList()
  const tokens = list?.tokens
  return useQuery({
    queryKey: ['my-holdings', LAUNCHPAD_ADDRESSES.join(), address, tokens?.length],
    enabled: Boolean(publicClient && address && tokens),
    refetchInterval: 12_000,
    queryFn: async (): Promise<Holding[]> => {
      if (!publicClient || !address || !tokens) return []
      const balances = await Promise.all(
        tokens.map((info) => publicClient.readContract({ address: info.token, abi: erc20Abi, functionName: 'balanceOf', args: [address] })),
      )
      return tokens.map((info, index) => ({ info, balance: balances[index] ?? 0n })).filter((holding) => holding.balance > 0n)
    },
  })
}

/**
 * Bonding-curve trades made by the connected wallet. Trade logs are filtered by the indexed trader, scanned
 * from the oldest launch's block, then only new blocks on each refresh.
 */
export function useMyTrades() {
  const { address } = useAccount()
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  const queryClient = useQueryClient()
  const { data: list } = useTokenList()
  const tokens = list?.tokens
  const key = ['my-trades', LAUNCHPAD_ADDRESSES.join(), address]

  return useQuery({
    queryKey: key,
    enabled: Boolean(publicClient && LAUNCHPAD_ADDRESSES.length > 0 && address && tokens && tokens.length > 0),
    refetchInterval: 15_000,
    structuralSharing: false,
    queryFn: async (): Promise<MyTradesData | undefined> => {
      if (!publicClient || LAUNCHPAD_ADDRESSES.length === 0 || !address || !tokens || tokens.length === 0) return undefined
      const previous = queryClient.getQueryData<MyTradesData>(key)
      const head = await publicClient.getBlockNumber()
      const oldest = tokens.reduce((min, info) => (info.createdBlock < min ? info.createdBlock : min), head)
      const floor = head > MAX_LOOKBACK_BLOCKS ? head - MAX_LOOKBACK_BLOCKS : 0n
      const from = previous ? previous.lastBlock + 1n : oldest > floor ? oldest : floor
      if (from > head) return previous

      const found: MyTrade[] = []
      const results = await scanRanges(from, head, (fromBlock, toBlock) =>
        publicClient.getLogs({ address: LAUNCHPAD_ADDRESSES, event: tradeEvent, args: { trader: address }, fromBlock, toBlock }),
      )
      {
        for (const logs of results) {
          for (const log of logs) {
            const { token, isBuy, qmsAmount, tokenAmount, feeQms, virtualQms, virtualTokens, timestamp } = log.args
            if (!token || isBuy === undefined || qmsAmount === undefined || tokenAmount === undefined) continue
            found.push({
              id: `${log.transactionHash}-${log.logIndex}`,
              token,
              isBuy,
              qms: qmsAmount,
              fee: feeQms ?? 0n,
              tokens: tokenAmount,
              price: virtualTokens && virtualQms ? (virtualQms * 10n ** 18n) / virtualTokens : 0n,
              time: Number(timestamp ?? 0n),
              hash: log.transactionHash,
            })
          }
        }
      }
      const trades = [...(previous?.trades ?? []), ...found].sort((a, b) => a.time - b.time)
      return { trades, lastBlock: head }
    },
  })
}
