import { useQuery } from '@tanstack/react-query'
import { useAccount, usePublicClient } from 'wagmi'
import type { Address } from 'viem'
import { PROFILES_ADDRESS, QMS_CHAIN_ID } from '@/lib/chain'
import { profilesAbi } from '@/lib/profilesAbi'
import { useProfileName } from './useProfile'

const BATCH = 200

/**
 * Public profile names for a set of wallets, read from the QMSProfiles registry in batches.
 * Without a registry only the connected wallet's own name (saved in this browser) is known.
 * Keys of the returned map are lowercase addresses; wallets without a name are absent.
 */
export function useProfileNames(addresses: Array<string | undefined>) {
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  const { address: me } = useAccount()
  const { name: localName } = useProfileName(me)

  const unique = [...new Set(addresses.filter((entry): entry is string => Boolean(entry)).map((entry) => entry.toLowerCase()))].sort()

  const { data } = useQuery({
    queryKey: ['profile-names', PROFILES_ADDRESS, unique.join(',')],
    enabled: Boolean(publicClient && PROFILES_ADDRESS && unique.length > 0),
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async (): Promise<Array<[string, string]>> => {
      const registry = PROFILES_ADDRESS
      if (!publicClient || !registry) return []
      const found: Array<[string, string]> = []
      for (let i = 0; i < unique.length; i += BATCH) {
        const slice = unique.slice(i, i + BATCH) as Address[]
        const names = await publicClient.readContract({ address: registry, abi: profilesAbi, functionName: 'namesOf', args: [slice] })
        slice.forEach((account, index) => {
          const name = names[index]
          if (name) found.push([account, name])
        })
      }
      return found
    },
  })

  const map = new Map<string, string>(data ?? [])
  if (me && localName && !map.has(me.toLowerCase()) && !PROFILES_ADDRESS) map.set(me.toLowerCase(), localName)
  return map
}
