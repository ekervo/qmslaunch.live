import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { encodeFunctionData, type Address } from 'viem'
import { ExternalLink, HandCoins, Info, Landmark } from 'lucide-react'
import { useAccount } from 'wagmi'
import { useFeeEarnings } from '@/hooks/useFeeEarnings'
import { useLaunchpadFees, type LaunchpadFees } from '@/hooks/useTokens'
import { useTx } from '@/hooks/useTx'
import { explorerAddress, explorerTx } from '@/lib/chain'
import { isUserCancel, parseTxError } from '@/lib/errors'
import { formatQms, shortAddress } from '@/lib/format'
import { launchpadAbi } from '@/lib/launchpadAbi'

type Kind = 'creator' | 'platform'

/**
 * Claims for the connected wallet. Trade fees are normally paid per trade; these amounts are only fees a
 * wallet could not receive directly (for example a contract wallet that rejects native QMS), held by each launchpad.
 */
export function FeesCard() {
  const { address } = useAccount()
  const { data: fees } = useLaunchpadFees()
  const { data: earned, isLoading: earnedLoading } = useFeeEarnings()
  const queryClient = useQueryClient()
  const { send, busy } = useTx()
  const [claiming, setClaiming] = useState<string | undefined>()

  if (!address) return null

  const claim = async (kind: Kind, entry: LaunchpadFees) => {
    const key = `${kind}-${entry.launchpad}`
    setClaiming(key)
    try {
      const receipt = await send({
        to: entry.launchpad,
        data: encodeFunctionData({
          abi: launchpadAbi,
          functionName: kind === 'creator' ? 'claimCreatorFees' : 'claimPlatformFees',
          args: [address],
        }),
      })
      toast.success(kind === 'creator' ? 'Creator fees claimed' : 'Platform fees claimed', {
        action: { label: 'View', onClick: () => window.open(explorerTx(receipt.transactionHash), '_blank', 'noopener') },
      })
      await queryClient.invalidateQueries()
    } catch (error) {
      if (!isUserCancel(error)) toast.error(parseTxError(error))
    } finally {
      setClaiming(undefined)
    }
  }

  const creatorTotal = (fees ?? []).reduce((sum, entry) => sum + entry.creatorPending, 0n)
  // Claim boxes exist only for fees a wallet could not receive; with nothing waiting they would just show 0.
  const platformRows = (fees ?? []).filter((entry) => (entry.isRecipient || entry.isOwner) && entry.platformPending > 0n)
  const creatorRows = (fees ?? []).filter((entry) => entry.creatorPending > 0n)

  return (
    <section className="glass-card mt-3 rounded-3xl p-5" aria-label="Fees">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="display text-xl">Fees</h2>
        <p className="text-xs text-pretty" style={{ color: 'var(--subtle)' }}>
          Fees arrive automatically with every trade.
        </p>
      </div>

      <div
        role="note"
        className="mt-4 flex items-start gap-3 rounded-2xl p-4 text-sm text-pretty"
        style={{ background: 'var(--accent-soft)', border: '1px solid rgba(240,221,72,0.35)' }}
      >
        <Info className="mt-0.5 size-4 shrink-0" style={{ color: 'var(--accent-text)' }} aria-hidden="true" />
        <div>
          <p className="font-bold">You do not need to claim trade fees.</p>
          <p className="mt-1" style={{ color: 'var(--muted)' }}>
            On every buy and sell, 70% of the trading fee is sent to the token creator&apos;s wallet and 30% to the platform fee wallet,
            inside that same transaction. Your balance rises as trades happen. Check <span className="font-semibold">Earned so far</span>{' '}
            for the total already paid to you. Only if a fee ever cannot be delivered (for example to a contract wallet that rejects
            QMS) does a claim box appear here.
          </p>
        </div>
      </div>

      <div className="mt-4 rounded-2xl p-4 glass-inner">
        <h3 className="text-sm font-bold">Earned so far</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--subtle)' }}>Creator fees (70%)</p>
            <p className="display mt-1 text-2xl">{earned ? formatQms(earned.creator.amount, 4) : earnedLoading ? '...' : '0'} QMS</p>
            <p className="text-xs" style={{ color: 'var(--muted)' }}>
              {earned ? `${earned.creator.trades} trades across ${earned.creator.tokens} token${earned.creator.tokens === 1 ? '' : 's'} you created` : 'Reading trades...'}
            </p>
          </div>
          {(fees ?? []).some((entry) => entry.isRecipient) && (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--subtle)' }}>Platform fees (30%)</p>
              <p className="display mt-1 text-2xl">{earned ? formatQms(earned.platform.amount, 4) : earnedLoading ? '...' : '0'} QMS</p>
              <p className="text-xs" style={{ color: 'var(--muted)' }}>
                {earned ? `${earned.platform.trades} trades on the launchpads that pay this wallet` : 'Reading trades...'}
              </p>
            </div>
          )}
        </div>
        <p className="mt-3 text-xs text-pretty" style={{ color: 'var(--subtle)' }}>
          These were already sent to your wallet inside each trade. When you trade your own token, your wallet pays the fee and gets it
          back in the same transaction, so your balance only moves by the rest.
        </p>
      </div>

      {(creatorRows.length > 0 || platformRows.length > 0) && (
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {creatorRows.length > 0 && (
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold">
            <HandCoins className="size-4" style={{ color: 'var(--accent-text)' }} aria-hidden="true" /> Undelivered creator fees
            <span className="mono ml-auto text-sm" style={{ color: 'var(--muted)' }}>{formatQms(creatorTotal, 4)} QMS</span>
          </h3>
          <ul className="mt-2 divide-y rounded-2xl glass-inner" style={{ borderColor: 'var(--border)' }}>
            {creatorRows.map((entry) => (
              <li key={entry.launchpad} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">Launchpad V{entry.version}</p>
                  <a
                    className="mono inline-flex items-center gap-1 text-[11px] underline underline-offset-2"
                    style={{ color: 'var(--subtle)' }}
                    href={explorerAddress(entry.launchpad)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {shortAddress(entry.launchpad)} <ExternalLink className="size-3" />
                  </a>
                </div>
                <div className="flex items-center gap-3">
                  <span className="mono text-sm tabular-nums">{formatQms(entry.creatorPending, 4)} QMS</span>
                  <ClaimButton
                    disabled={busy || entry.creatorPending === 0n}
                    working={claiming === `creator-${entry.launchpad}`}
                    onClick={() => void claim('creator', entry)}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
        )}

        {platformRows.length > 0 && (
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <Landmark className="size-4" style={{ color: 'var(--accent-text)' }} aria-hidden="true" /> Undelivered platform fees
              <span className="mono ml-auto text-sm" style={{ color: 'var(--muted)' }}>
                {formatQms(platformRows.reduce((sum, entry) => sum + entry.platformPending, 0n), 4)} QMS
              </span>
            </h3>
            <ul className="mt-2 divide-y rounded-2xl glass-inner" style={{ borderColor: 'var(--border)' }}>
              {platformRows.map((entry) => (
                <li key={entry.launchpad} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">Launchpad V{entry.version}</p>
                      <p className="text-[11px]" style={{ color: 'var(--subtle)' }}>
                        {entry.isRecipient ? 'You are the platform fee recipient' : 'You own this contract'}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="mono text-sm tabular-nums">{formatQms(entry.platformPending, 4)} QMS</span>
                      <ClaimButton
                        disabled={busy || !entry.isRecipient || entry.platformPending === 0n}
                        working={claiming === `platform-${entry.launchpad}`}
                        onClick={() => void claim('platform', entry)}
                      />
                    </div>
                  </div>
                  {!entry.isRecipient && (
                    <p className="mt-2 text-xs text-pretty" style={{ color: 'var(--muted)' }}>
                      Only the platform fee recipient <RecipientLink address={entry.recipient} /> can claim these, and the contract
                      cannot change it. Connect that wallet to claim.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      )}
    </section>
  )
}

function RecipientLink({ address }: { address: Address }) {
  return (
    <a className="mono underline underline-offset-2" href={explorerAddress(address)} target="_blank" rel="noopener noreferrer">
      {shortAddress(address)}
    </a>
  )
}

function ClaimButton({ disabled, working, onClick }: { disabled: boolean; working: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="inline-flex min-h-10 items-center rounded-full px-4 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-45"
      style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
    >
      {working ? 'Claiming...' : 'Claim'}
    </button>
  )
}
