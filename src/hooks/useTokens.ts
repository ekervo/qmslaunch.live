import { useQuery } from '@tanstack/react-query'
import { useAccount, usePublicClient } from 'wagmi'
import type { Address } from 'viem'
import { LAUNCHPAD_ADDRESS, QMS_CHAIN_ID } from '@/lib/chain'
import { launchpadAbi } from '@/lib/launchpadAbi'

export interface TokenInfo {
  token: Address
  creator: Address
  createdAt: bigint
  name: string
  symbol: string
  virtualQms: bigint
  virtualTokens: bigint
  realQms: bigint
  curveTokensRemaining: bigint
  graduated: boolean
  pair: Address
  graduationTargetAtCreate: bigint
  initVirtualQms: bigint
  createdBlock: bigint
  graduatedBlock: bigint
}

const LIST_LIMIT = 48n

/** Newest launches first, refreshed every 5s from the latest block. */
export function useTokenList() {
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  return useQuery({
    queryKey: ['tokens', LAUNCHPAD_ADDRESS],
    enabled: Boolean(publicClient && LAUNCHPAD_ADDRESS),
    refetchInterval: 5_000,
    queryFn: async (): Promise<{ total: bigint; tokens: TokenInfo[] }> => {
      const launchpad = LAUNCHPAD_ADDRESS
      if (!publicClient || !launchpad) return { total: 0n, tokens: [] }
      const total = await publicClient.readContract({
        address: launchpad,
        abi: launchpadAbi,
        functionName: 'allTokensLength',
      })
      if (total === 0n) return { total, tokens: [] }
      const offset = total > LIST_LIMIT ? total - LIST_LIMIT : 0n
      const addresses = await publicClient.readContract({
        address: launchpad,
        abi: launchpadAbi,
        functionName: 'getTokens',
        args: [offset, LIST_LIMIT],
      })
      const infos = await Promise.all(
        addresses.map((token) =>
          publicClient.readContract({
            address: launchpad,
            abi: launchpadAbi,
            functionName: 'getTokenInfo',
            args: [token],
          }),
        ),
      )
      return { total, tokens: [...infos].reverse() }
    },
  })
}

/** One token, refreshed every 3s (used by the trading panel). */
export function useTokenInfo(token: Address | undefined) {
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  return useQuery({
    queryKey: ['token', LAUNCHPAD_ADDRESS, token],
    enabled: Boolean(publicClient && LAUNCHPAD_ADDRESS && token),
    refetchInterval: 3_000,
    queryFn: async (): Promise<TokenInfo | undefined> => {
      if (!publicClient || !LAUNCHPAD_ADDRESS || !token) return undefined
      return publicClient.readContract({
        address: LAUNCHPAD_ADDRESS,
        abi: launchpadAbi,
        functionName: 'getTokenInfo',
        args: [token],
      })
    },
  })
}

/** Creator fees that could not be paid directly and wait to be claimed. */
export function usePendingCreatorFees() {
  const { address } = useAccount()
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  return useQuery({
    queryKey: ['pending-fees', LAUNCHPAD_ADDRESS, address],
    enabled: Boolean(publicClient && LAUNCHPAD_ADDRESS && address),
    refetchInterval: 10_000,
    queryFn: async (): Promise<bigint> => {
      if (!publicClient || !LAUNCHPAD_ADDRESS || !address) return 0n
      return publicClient.readContract({
        address: LAUNCHPAD_ADDRESS,
        abi: launchpadAbi,
        functionName: 'pendingCreatorFees',
        args: [address],
      })
    },
  })
}

/** Owner-updatable launch parameters (apply to tokens created from now on). */
export function useLaunchParams() {
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  return useQuery({
    queryKey: ['launch-params', LAUNCHPAD_ADDRESS],
    enabled: Boolean(publicClient && LAUNCHPAD_ADDRESS),
    refetchInterval: 15_000,
    queryFn: async (): Promise<{ creationFee: bigint; graduationTarget: bigint }> => {
      const launchpad = LAUNCHPAD_ADDRESS
      if (!publicClient || !launchpad) throw new Error('Launchpad not configured')
      const [creationFee, graduationTarget] = await Promise.all([
        publicClient.readContract({ address: launchpad, abi: launchpadAbi, functionName: 'creationFee' }),
        publicClient.readContract({ address: launchpad, abi: launchpadAbi, functionName: 'graduationTarget' }),
      ])
      return { creationFee, graduationTarget }
    },
  })
}

/** Wall-clock seconds, ticking every `intervalMs`. */
export { useNow } from './useNow'
