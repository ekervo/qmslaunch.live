import { useQuery } from '@tanstack/react-query'
import { useAccount, usePublicClient } from 'wagmi'
import { erc20Abi, type Address } from 'viem'
import { QMS_CHAIN_ID } from '@/lib/chain'
import { ASSETS, EXT_WQMS, type Asset, type AssetSymbol } from '@/lib/qwap'
import { loadPools, qmsPerWhole, eligiblePools, type Pool } from '@/lib/qwapRouting'

/** The external QWAP pools (re-read every 15 seconds). `data` is undefined while loading or when QWAP cannot be read. */
export function useExtPools() {
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  return useQuery({
    queryKey: ['ext-qwap-pools'],
    enabled: Boolean(publicClient),
    refetchInterval: 15_000,
    staleTime: 10_000,
    queryFn: async (): Promise<Pool[]> => {
      if (!publicClient) return []
      return loadPools(publicClient)
    },
  })
}

export type AssetBalances = Partial<Record<AssetSymbol | 'WQMS', bigint>>

/** Balances of native QMS, WQMS and the listed assets for the connected wallet (re-read every 8 seconds). */
export function useAssetBalances() {
  const { address } = useAccount()
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  return useQuery({
    queryKey: ['asset-balances', address],
    enabled: Boolean(publicClient && address),
    refetchInterval: 8_000,
    queryFn: async (): Promise<AssetBalances> => {
      if (!publicClient || !address) return {}
      const read = (token: Address) => publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [address] }).catch(() => 0n)
      const [native, wqms, ...rest] = await Promise.all([
        publicClient.getBalance({ address }),
        read(EXT_WQMS),
        ...ASSETS.filter((asset) => asset.address).map((asset) => read(asset.address as Address)),
      ])
      const balances: AssetBalances = { QMS: native, WQMS: wqms }
      ASSETS.filter((asset) => asset.address).forEach((asset, index) => {
        balances[asset.symbol] = rest[index] ?? 0n
      })
      return balances
    },
  })
}

/** Assets that have a usable QWAP pool against QMS right now; native QMS is always available. */
export function useAvailableAssets(): Asset[] {
  const { data: pools } = useExtPools()
  if (!pools) return ASSETS.filter((asset) => asset.symbol === 'QMS')
  const usable = eligiblePools(pools)
  const prices = qmsPerWhole(usable)
  return ASSETS.filter((asset) => asset.symbol === 'QMS' || (asset.address && prices.has(asset.address.toLowerCase())))
}
