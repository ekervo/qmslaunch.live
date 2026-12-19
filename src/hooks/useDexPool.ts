import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { zeroAddress, type Address } from 'viem'
import { DEX_FACTORY_V2_ADDRESS, DEX_ROUTER_V2_ADDRESS, QMS_CHAIN_ID, WQMS_ADDRESS } from '@/lib/chain'
import { pairAbi } from '@/lib/dexAbi'
import { isDexHidden } from '@/lib/denylist'
import { factoryV2Abi, routerV2Abi } from '@/lib/dexV2Abi'
import type { TokenInfo } from './useTokens'

export interface DexPool {
  router: Address
  wqms: Address
  pair: Address
  /** Reserve of wrapped QMS, in wei. */
  qms: bigint
  /** Reserve of the token, in wei. */
  tokens: bigint
  hasLiquidity: boolean
}

/** True when the new DEX router is configured for this deployment. */
export const dexConfigured = Boolean(DEX_ROUTER_V2_ADDRESS)

/**
 * The token / WQMS pool on the new UniswapV2-compatible DEX. Swaps are offered ONLY for tokens that graduated
 * through Launchpad V2 (the pair that launchpad created), and never for denylisted pools (an application-level
 * filter that cannot stop direct onchain calls). `pool` is undefined while loading, when the DEX is not configured,
 * when no pair exists yet, or when the token is not eligible (Launchpad V1 tokens, curve-stage tokens, hidden pools).
 */
export function useDexPool(info: TokenInfo | undefined) {
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  const query = useQuery({
    queryKey: ['dex-v2-pool', DEX_ROUTER_V2_ADDRESS, DEX_FACTORY_V2_ADDRESS, info?.token, info?.version, info?.graduated],
    enabled: Boolean(publicClient && DEX_ROUTER_V2_ADDRESS && info && info.version === 2 && info.graduated && !isDexHidden(info.token, info.pair)),
    refetchInterval: 8_000,
    queryFn: async (): Promise<DexPool | null> => {
      const router = DEX_ROUTER_V2_ADDRESS
      if (!publicClient || !router || !info) return null
      if (info.version !== 2 || !info.graduated || isDexHidden(info.token, info.pair)) return null
      const [wqms, routerFactory] = await Promise.all([
        publicClient.readContract({ address: router, abi: routerV2Abi, functionName: 'WETH' }).catch(() => WQMS_ADDRESS),
        DEX_FACTORY_V2_ADDRESS ? Promise.resolve(DEX_FACTORY_V2_ADDRESS) : publicClient.readContract({ address: router, abi: routerV2Abi, functionName: 'factory' }),
      ])
      const pair = await publicClient.readContract({ address: routerFactory, abi: factoryV2Abi, functionName: 'getPair', args: [info.token, wqms] })
      if (pair === zeroAddress || pair.toLowerCase() !== info.pair.toLowerCase()) return null
      const [reserves, token0] = await Promise.all([
        publicClient.readContract({ address: pair, abi: pairAbi, functionName: 'getReserves' }),
        publicClient.readContract({ address: pair, abi: pairAbi, functionName: 'token0' }),
      ])
      const tokenIsZero = token0.toLowerCase() === info.token.toLowerCase()
      const tokens = tokenIsZero ? reserves[0] : reserves[1]
      const qms = tokenIsZero ? reserves[1] : reserves[0]
      return { router, wqms, pair, qms, tokens, hasLiquidity: tokens > 0n && qms > 0n }
    },
  })
  return { pool: query.data ?? undefined, isLoading: query.isLoading }
}
