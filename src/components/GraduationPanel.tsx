import { useQuery, useQueryClient } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { encodeFunctionData } from 'viem'
import { toast } from 'sonner'
import { ArrowUpRight, Flame, GraduationCap, Loader2, Search } from 'lucide-react'
import type { TokenInfo } from '@/hooks/useTokens'
import { useTx } from '@/hooks/useTx'
import { DEAD_ADDRESS, QMS_CHAIN_ID, explorerAddress, explorerToken, explorerTx } from '@/lib/chain'
import { launchpadV2ExtraAbi } from '@/lib/dexV2Abi'
import { launchpadAbi } from '@/lib/launchpadAbi'
import { isUserCancel, parseTxError } from '@/lib/errors'
import { formatQms } from '@/lib/format'
import { Link } from '@/lib/router'
import type { TokenStage } from './StatusBadge'

interface GraduationPanelProps {
  info: TokenInfo
  stage: TokenStage
}

/** Manual graduate fallback (curve full, not graduated) and post-graduation links. */
export function GraduationPanel({ info, stage }: GraduationPanelProps) {
  const queryClient = useQueryClient()
  const { send, phase, busy } = useTx()
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  // Launchpad V2 sends every LP token to a vault fixed at deployment; show where.
  const { data: vault } = useQuery({
    queryKey: ['lp-vault', info.launchpad],
    enabled: Boolean(publicClient && info.version === 2),
    staleTime: Infinity,
    queryFn: () => publicClient?.readContract({ address: info.launchpad, abi: launchpadV2ExtraAbi, functionName: 'lpVault' }),
  })

  const graduate = async () => {
    if (!info.launchpad) return
    try {
      const receipt = await send({
        to: info.launchpad,
        data: encodeFunctionData({ abi: launchpadAbi, functionName: 'graduate', args: [info.token] }),
      })
      toast.success(`${info.symbol} graduated to the DEX. LP ${info.version === 2 ? 'locked' : 'burned'}.`, {
        action: { label: 'View tx', onClick: () => window.open(explorerTx(receipt.transactionHash), '_blank', 'noopener') },
      })
      await queryClient.invalidateQueries()
    } catch (error) {
      if (!isUserCancel(error)) toast.error(parseTxError(error))
    }
  }

  if (stage === 'pending') {
    return (
      <div className="rounded-2xl p-4" style={{ background: 'rgba(241,194,125,0.1)', border: '1px solid rgba(241,194,125,0.3)' }}>
        <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--warn)' }}>
          <GraduationCap className="size-4" /> Curve is full
        </div>
        <p className="mt-1 text-sm text-pretty" style={{ color: 'var(--muted)' }}>
          {formatQms(info.graduationTargetAtCreate, 2)} QMS collected. Trading on the curve is closed until liquidity is added to the router. Anyone can finish this now.
        </p>
        <button
          onClick={() => void graduate()}
          disabled={busy}
          className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:opacity-50"
          style={{ background: 'var(--warn)', color: 'var(--on-solid)' }}
        >
          {busy && <Loader2 className="size-4 animate-spin" />}
          {phase === 'signing' ? 'Confirm in wallet...' : phase === 'confirming' ? 'Confirming on QMS...' : 'Graduate to Router'}
        </button>
      </div>
    )
  }

  if (stage === 'graduated') {
    return (
      <div className="rounded-2xl p-4" style={{ background: 'rgba(0,229,176,0.1)', border: '1px solid rgba(0,229,176,0.3)' }}>
        <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--success)' }}>
          <Flame className="size-4" /> Graduated &amp; LP {info.version === 2 ? 'Locked' : 'Burned'}
        </div>
        <p className="mt-1 text-sm text-pretty" style={{ color: 'var(--muted)' }}>
          {formatQms(info.graduationTargetAtCreate, 2)} QMS and 200M {info.symbol} were added to the DEX. Curve buying and selling is disabled.
        </p>
        <a
          href={explorerAddress(info.version === 2 && vault ? vault : DEAD_ADDRESS)}
          target="_blank"
          rel="noopener noreferrer"
          className="mono mt-3 block break-all rounded-xl px-3 py-2 text-[11px] glass-inner"
          style={{ color: 'var(--ink-2)' }}
        >
          {info.version === 2 ? <>LP locked in the launchpad vault {vault ?? ''}</> : <>LP burned to {DEAD_ADDRESS}</>}
        </a>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <Link
            to={`/qwap/${info.token}`}
            className="flex min-h-12 items-center justify-center gap-1.5 rounded-2xl text-sm font-semibold"
            style={{ background: 'var(--success)', color: 'var(--on-solid)' }}
          >
            Swap on QWAP <ArrowUpRight className="size-4" />
          </Link>
          <a
            href={explorerToken(info.token)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-12 items-center justify-center gap-1.5 rounded-2xl text-sm font-semibold"
            style={{ background: 'rgb(var(--tint) / 0.08)', color: 'var(--ink)' }}
          >
            <Search className="size-4" /> Inspect on QMSScan
          </a>
        </div>
        <a
          href={explorerAddress(info.pair)}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 block text-center text-xs underline underline-offset-2"
          style={{ color: 'var(--subtle)' }}
        >
          View liquidity pair
        </a>
      </div>
    )
  }

  return null
}
