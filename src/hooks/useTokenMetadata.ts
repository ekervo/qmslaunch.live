import { useQueries, useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { getAbiItem } from 'viem'
import { LAUNCHPAD_ADDRESS, QMS_CHAIN_ID } from '@/lib/chain'
import { launchpadAbi } from '@/lib/launchpadAbi'
import { parseMetadata, type TokenMetadata } from '@/lib/metadata'
import type { TokenInfo } from './useTokens'

const metadataEvent = getAbiItem({ abi: launchpadAbi, name: 'TokenMetadata' })

type MetadataSource = Pick<TokenInfo, 'token' | 'creator' | 'createdBlock'>
type Client = NonNullable<ReturnType<typeof usePublicClient>>

/** Shared by the single and bulk hooks so both use one cache entry per token. */
function metadataQuery(publicClient: Client | undefined, info: MetadataSource | undefined) {
  return {
    queryKey: ['token-metadata', LAUNCHPAD_ADDRESS, info?.token],
    enabled: Boolean(publicClient && LAUNCHPAD_ADDRESS && info),
    staleTime: Infinity,
    gcTime: 60 * 60_000,
    queryFn: async (): Promise<TokenMetadata> => {
      const launchpad = LAUNCHPAD_ADDRESS
      if (!publicClient || !launchpad || !info) return {}
      const logs = await publicClient.getLogs({
        address: launchpad,
        event: metadataEvent,
        args: { token: info.token },
        fromBlock: info.createdBlock,
        toBlock: info.createdBlock,
      })
      // The creator is checked so another account cannot attach details to a token.
      const log = logs.find((entry) => entry.args.creator?.toLowerCase() === info.creator.toLowerCase())
      return parseMetadata(log?.args.metadata)
    },
  }
}

/** Reads the creator's description, links and logo from the TokenMetadata log in the creation block. */
export function useTokenMetadata(info: MetadataSource | undefined) {
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  return useQuery(metadataQuery(publicClient, info))
}

/** Metadata for many tokens at once, keyed by lowercase token address. */
export function useTokensMetadata(tokens: MetadataSource[]): Map<string, TokenMetadata> {
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  const results = useQueries({ queries: tokens.map((info) => metadataQuery(publicClient, info)) })
  const map = new Map<string, TokenMetadata>()
  tokens.forEach((info, index) => {
    const data = results[index]?.data
    if (data) map.set(info.token.toLowerCase(), data)
  })
  return map
}
