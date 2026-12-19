import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { ShieldCheck } from 'lucide-react'
import { QMS_CHAIN_ID } from '@/lib/chain'
import { Link } from '@/lib/router'

interface FinalityData {
  latest: number
  finalized: number
  lagBlocks: number
  lagSeconds: number
}

interface FinalityApi {
  latest: { number: string }
  finalized: { number: string; timestamp: number }
  lagBlocks: number
  lagSeconds: number
}

/** Live finality status: /api/finality when the site has it, otherwise the chain's own RPC. */
function useFinality() {
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  return useQuery({
    queryKey: ['finality'],
    refetchInterval: 10_000,
    retry: 1,
    queryFn: async (): Promise<FinalityData> => {
      try {
        const response = await fetch('/api/finality')
        if (response.ok) {
          const data = (await response.json()) as FinalityApi
          return { latest: Number(data.latest.number), finalized: Number(data.finalized.number), lagBlocks: data.lagBlocks, lagSeconds: data.lagSeconds }
        }
      } catch {
        // The API is not deployed here; read the chain directly.
      }
      if (!publicClient) throw new Error('No RPC client')
      const [latest, finalized] = await Promise.all([publicClient.getBlock({ blockTag: 'latest' }), publicClient.getBlock({ blockTag: 'finalized' })])
      return {
        latest: Number(latest.number),
        finalized: Number(finalized.number),
        lagBlocks: Number(latest.number - finalized.number),
        lagSeconds: Math.max(0, Number(latest.timestamp - finalized.timestamp)),
      }
    },
  })
}

interface FinalityBadgeProps {
  /** "compact" fits the header, "full" spells out the latest and finalized block. */
  variant?: 'compact' | 'full'
}

/** QMS v1 post-quantum finality: hybrid ML-DSA-44 + Ed25519 signatures on every finalized block. */
export function FinalityBadge({ variant = 'compact' }: FinalityBadgeProps) {
  const { data, isError } = useFinality()
  const live = Boolean(data) && !isError
  const title = data
    ? `QMS v1 hybrid finality (ML-DSA-44 + Ed25519). Finalized block #${data.finalized}, latest #${data.latest}, ${data.lagBlocks} blocks (${data.lagSeconds}s) behind.`
    : 'QMS v1 hybrid finality (ML-DSA-44 + Ed25519)'

  return (
    <Link
      to="/docs/quantum-finality"
      title={title}
      className="inline-flex min-h-9 items-center gap-2 rounded-full px-3 text-xs font-semibold"
      style={{ background: 'rgba(141,216,159,0.12)', border: '1px solid rgba(141,216,159,0.35)', color: 'var(--success)' }}
    >
      <span className="relative flex size-2" aria-hidden="true">
        {live && <span className="absolute inline-flex size-full animate-ping rounded-full opacity-60" style={{ background: 'currentColor' }} />}
        <span className="relative inline-flex size-2 rounded-full" style={{ background: live ? 'currentColor' : 'var(--subtle)' }} />
      </span>
      <ShieldCheck className="size-3.5" aria-hidden="true" />
      <span>{variant === 'compact' ? 'PQ Finality' : 'QMS v1 PQ Finality'}</span>
      {data && (
        <span className="mono tabular-nums" style={{ color: 'var(--ink-2)' }}>
          {variant === 'compact' ? `#${data.finalized}` : `final #${data.finalized} · latest #${data.latest}`}
        </span>
      )}
    </Link>
  )
}
