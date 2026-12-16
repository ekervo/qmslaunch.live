import { useEffect, useRef } from 'react'
import { useAccount, useSwitchChain } from 'wagmi'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { QMS_CHAIN_ID } from '@/lib/chain'

/**
 * Chain 19480 guard. Prompts the wallet to add or switch to QMS Testnet 2 once on connect,
 * and keeps a banner with a retry button while the wallet is on another network.
 */
export function ChainGuard() {
  const { address, chainId, isConnected } = useAccount()
  const { switchChainAsync, isPending } = useSwitchChain()
  const prompted = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (!isConnected || !address || chainId === QMS_CHAIN_ID) return
    if (prompted.current === address) return
    prompted.current = address
    switchChainAsync({ chainId: QMS_CHAIN_ID }).catch(() => {
      // The banner below lets the user retry after dismissing the wallet prompt.
    })
  }, [isConnected, address, chainId, switchChainAsync])

  if (!isConnected || chainId === QMS_CHAIN_ID) return null

  return (
    <div className="border-b" style={{ borderColor: 'rgba(241,194,125,0.3)', background: 'rgba(241,194,125,0.1)' }}>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-2 text-sm" style={{ color: 'var(--warn)' }}>
          <AlertTriangle className="size-4 shrink-0" />
          Your wallet is on the wrong network. Switch to QMS Testnet 2 (chain {QMS_CHAIN_ID}) to trade.
        </div>
        <button
          onClick={() => void switchChainAsync({ chainId: QMS_CHAIN_ID }).catch(() => undefined)}
          disabled={isPending}
          className="flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-60"
          style={{ background: 'var(--warn)', color: 'var(--on-solid)' }}
        >
          {isPending && <Loader2 className="size-4 animate-spin" />}
          Switch network
        </button>
      </div>
    </div>
  )
}
