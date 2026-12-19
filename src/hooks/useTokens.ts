import { useQuery } from '@tanstack/react-query'
import { useAccount, usePublicClient } from 'wagmi'
import type { Address } from 'viem'
import { LAUNCHPADS, PRIMARY_LAUNCHPAD, QMS_CHAIN_ID } from '@/lib/chain'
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
  /** The launchpad contract that created this token, and its version (1 = immutable V1, 2 = pair created at graduation). */
  launchpad: Address
  version: 1 | 2
}

const LIST_LIMIT = 48n

type Client = NonNullable<ReturnType<typeof usePublicClient>>
const withLaunchpad = (info: Omit<TokenInfo, 'launchpad' | 'version'>, entry: (typeof LAUNCHPADS)[number]): TokenInfo => ({
  ...info,
  launchpad: entry.address,
  version: entry.version,
})

async function readLaunches(publicClient: Client, entry: (typeof LAUNCHPADS)[number]) {
  const total = await publicClient.readContract({ address: entry.address, abi: launchpadAbi, functionName: 'allTokensLength' })
  if (total === 0n) return { total, tokens: [] as TokenInfo[] }
  const offset = total > LIST_LIMIT ? total - LIST_LIMIT : 0n
  const addresses = await publicClient.readContract({
    address: entry.address,
    abi: launchpadAbi,
    functionName: 'getTokens',
    args: [offset, LIST_LIMIT],
  })
  const infos = await Promise.all(
    addresses.map((token) =>
      publicClient.readContract({ address: entry.address, abi: launchpadAbi, functionName: 'getTokenInfo', args: [token] }),
    ),
  )
  return { total, tokens: infos.map((info) => withLaunchpad(info, entry)) }
}

/** Newest launches first from every configured launchpad (V1 and V2), refreshed every 5s. */
export function useTokenList() {
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  return useQuery({
    queryKey: ['tokens', LAUNCHPADS.map((entry) => entry.address).join()],
    enabled: Boolean(publicClient && LAUNCHPADS.length > 0),
    refetchInterval: 5_000,
    queryFn: async (): Promise<{ total: bigint; tokens: TokenInfo[] }> => {
      if (!publicClient || LAUNCHPADS.length === 0) return { total: 0n, tokens: [] }
      // A launchpad that fails to answer must not hide the other one.
      const results = await Promise.all(LAUNCHPADS.map((entry) => readLaunches(publicClient, entry).catch(() => ({ total: 0n, tokens: [] as TokenInfo[] }))))
      const tokens = results
        .flatMap((result) => result.tokens)
        .sort((a, b) => Number(b.createdAt - a.createdAt))
        .slice(0, Number(LIST_LIMIT))
      return { total: results.reduce((sum, result) => sum + result.total, 0n), tokens }
    },
  })
}

/** One token, refreshed every 3s (used by the trading panel). It is looked up on V2 first, then V1. */
export function useTokenInfo(token: Address | undefined) {
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  return useQuery({
    queryKey: ['token', LAUNCHPADS.map((entry) => entry.address).join(), token],
    enabled: Boolean(publicClient && LAUNCHPADS.length > 0 && token),
    refetchInterval: 3_000,
    queryFn: async (): Promise<TokenInfo | undefined> => {
      if (!publicClient || LAUNCHPADS.length === 0 || !token) return undefined
      let lastError: unknown
      for (const entry of LAUNCHPADS) {
        try {
          const info = await publicClient.readContract({ address: entry.address, abi: launchpadAbi, functionName: 'getTokenInfo', args: [token] })
          return withLaunchpad(info, entry)
        } catch (error) {
          lastError = error
        }
      }
      throw lastError
    },
  })
}

/** Unpaid creator fees per launchpad (each contract holds its own), for the connected wallet. */
export function usePendingCreatorFeesByLaunchpad() {
  const { address } = useAccount()
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  return useQuery({
    queryKey: ['pending-fees-by-launchpad', LAUNCHPADS.map((entry) => entry.address).join(), address],
    enabled: Boolean(publicClient && LAUNCHPADS.length > 0 && address),
    refetchInterval: 10_000,
    queryFn: async (): Promise<Array<{ launchpad: Address; amount: bigint }>> => {
      if (!publicClient || !address) return []
      return Promise.all(
        LAUNCHPADS.map(async (entry) => ({
          launchpad: entry.address,
          amount: await publicClient
            .readContract({ address: entry.address, abi: launchpadAbi, functionName: 'pendingCreatorFees', args: [address] })
            .catch(() => 0n),
        })),
      )
    },
  })
}

export interface LaunchpadFees {
  launchpad: Address
  version: 1 | 2
  /** Creator fees that could not be paid to the connected wallet directly. */
  creatorPending: bigint
  /** Platform fees that could not be paid to the fee recipient directly (the same pool for every wallet). */
  platformPending: bigint
  recipient: Address
  owner: Address
  isRecipient: boolean
  isOwner: boolean
}

/** Per launchpad: the connected wallet's creator fees, and the platform fees with who may claim them. */
export function useLaunchpadFees() {
  const { address } = useAccount()
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  return useQuery({
    // Shares the 'pending-fees-by-launchpad' prefix so every claim refreshes both views.
    queryKey: ['pending-fees-by-launchpad', 'detail', LAUNCHPADS.map((entry) => entry.address).join(), address],
    enabled: Boolean(publicClient && LAUNCHPADS.length > 0 && address),
    refetchInterval: 10_000,
    queryFn: async (): Promise<LaunchpadFees[]> => {
      if (!publicClient || !address) return []
      const read = <T,>(launchpad: Address, functionName: 'pendingCreatorFees' | 'pendingPlatformFees' | 'platformFeeRecipient' | 'owner', fallback: T) =>
        (functionName === 'pendingCreatorFees'
          ? publicClient.readContract({ address: launchpad, abi: launchpadAbi, functionName, args: [address] })
          : publicClient.readContract({ address: launchpad, abi: launchpadAbi, functionName })
        ).then((value) => value as T).catch(() => fallback)
      return Promise.all(
        LAUNCHPADS.map(async (entry) => {
          const zero = '0x0000000000000000000000000000000000000000' as Address
          const [creatorPending, platformPending, recipient, owner] = await Promise.all([
            read<bigint>(entry.address, 'pendingCreatorFees', 0n),
            read<bigint>(entry.address, 'pendingPlatformFees', 0n),
            read<Address>(entry.address, 'platformFeeRecipient', zero),
            read<Address>(entry.address, 'owner', zero),
          ])
          return {
            launchpad: entry.address,
            version: entry.version,
            creatorPending,
            platformPending,
            recipient,
            owner,
            isRecipient: recipient.toLowerCase() === address.toLowerCase(),
            isOwner: owner.toLowerCase() === address.toLowerCase(),
          }
        }),
      )
    },
  })
}

/** Total creator fees waiting to be claimed across launchpads. */
export function usePendingCreatorFees() {
  const query = usePendingCreatorFeesByLaunchpad()
  return { ...query, data: query.data?.reduce((sum, entry) => sum + entry.amount, 0n) }
}

/** Owner-updatable launch parameters of the launchpad new tokens are created on. */
export function useLaunchParams() {
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  return useQuery({
    queryKey: ['launch-params', PRIMARY_LAUNCHPAD],
    enabled: Boolean(publicClient && PRIMARY_LAUNCHPAD),
    refetchInterval: 15_000,
    queryFn: async (): Promise<{ creationFee: bigint; graduationTarget: bigint }> => {
      const launchpad = PRIMARY_LAUNCHPAD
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
