import { useState } from 'react'
import { useAccount, useBalance, usePublicClient } from 'wagmi'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { encodeFunctionData, formatEther, parseEventLogs } from 'viem'
import { ConnectKitButton } from 'connectkit'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import type { TokenInfo } from '@/hooks/useTokens'
import { useTx } from '@/hooks/useTx'
import { QMS_CHAIN_ID, explorerTx } from '@/lib/chain'
import { launchpadAbi } from '@/lib/launchpadAbi'
import { isUserCancel, parseTxError } from '@/lib/errors'
import { applySlippage, formatBps, formatQms, formatTokens, parseInputAmount, sanitizeDecimal } from '@/lib/format'
import { Row } from './DetailRow'

interface BuyFormProps {
  info: TokenInfo
  slippageBps: number
}

const GAS_RESERVE = 5n * 10n ** 16n // keep 0.05 QMS for gas when using Max

export function BuyForm({ info, slippageBps }: BuyFormProps) {
  const { address, isConnected } = useAccount()
  const queryClient = useQueryClient()
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  const { send, phase, busy } = useTx()
  const [amount, setAmount] = useState('')
  const wei = parseInputAmount(amount)

  const { data: balance } = useBalance({
    address,
    chainId: QMS_CHAIN_ID,
    query: { enabled: isConnected, refetchInterval: 5_000 },
  })

  const { data: quote, isFetching } = useQuery({
    queryKey: ['quote-buy', info.token, wei?.toString()],
    enabled: Boolean(publicClient && info.launchpad && wei),
    refetchInterval: 4_000,
    queryFn: async () => {
      if (!publicClient || !info.launchpad || !wei) return undefined
      const [tokensOut, feeQms, qmsUsed, refund, feeBps] = await publicClient.readContract({
        address: info.launchpad,
        abi: launchpadAbi,
        functionName: 'quoteBuy',
        args: [info.token, wei],
      })
      return { tokensOut, feeQms, qmsUsed, refund, feeBps }
    },
  })

  const minOut = quote ? applySlippage(quote.tokensOut, slippageBps) : 0n
  const insufficient = Boolean(wei && balance && wei > balance.value)

  const submit = async () => {
    if (!info.launchpad || !wei || !quote || quote.tokensOut === 0n) return
    try {
      const receipt = await send({
        to: info.launchpad,
        value: wei,
        data: encodeFunctionData({ abi: launchpadAbi, functionName: 'buy', args: [info.token, minOut] }),
      })
      const events = parseEventLogs({ abi: launchpadAbi, logs: receipt.logs })
      const graduated = events.some((log) => log.eventName === 'Graduated')
      const failed = events.some((log) => log.eventName === 'GraduationFailed')
      const action = { label: 'View tx', onClick: () => window.open(explorerTx(receipt.transactionHash), '_blank', 'noopener') }
      if (graduated) toast.success(`${info.symbol} graduated to the DEX. LP ${info.version === 2 ? 'locked' : 'burned'}.`, { action })
      else if (failed) toast.warning('Curve is full. Graduation did not complete, use the Graduate button.', { action })
      else toast.success(`Bought ${info.symbol}`, { action })
      setAmount('')
      await queryClient.invalidateQueries()
    } catch (error) {
      if (!isUserCancel(error)) toast.error(parseTxError(error))
    }
  }

  const label = () => {
    if (phase === 'switching') return 'Switching network...'
    if (phase === 'signing') return 'Confirm in wallet...'
    if (phase === 'confirming') return 'Confirming on QMS...'
    if (!wei) return 'Enter an amount'
    if (insufficient) return 'Insufficient QMS balance'
    if (!quote || quote.tokensOut === 0n) return isFetching ? 'Getting quote...' : 'Cannot buy this amount'
    return `Buy ${info.symbol}`
  }

  return (
    <div className="space-y-3">
      <div className="rounded-2xl p-4 glass-inner">
        <div className="flex items-center justify-between">
          <span className="label-caps">You pay</span>
          <button
            type="button"
            disabled={!balance}
            onClick={() => balance && setAmount(formatEther(balance.value > GAS_RESERVE ? balance.value - GAS_RESERVE : 0n))}
            className="text-xs font-semibold disabled:opacity-40"
            style={{ color: 'var(--accent-text)' }}
          >
            {balance ? `Balance ${formatQms(balance.value, 3)} · Max` : 'Connect for balance'}
          </button>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <input
            inputMode="decimal"
            value={amount}
            onChange={(event) => {
              const next = sanitizeDecimal(event.target.value)
              if (next !== undefined) setAmount(next)
            }}
            placeholder="0.0"
            aria-label="QMS amount to spend"
            className="display w-full bg-transparent text-3xl font-bold tabular-nums outline-none"
            style={{ color: 'var(--ink)' }}
          />
          <span className="text-sm font-semibold" style={{ color: 'var(--subtle)' }}>QMS</span>
        </div>
        <div className="mt-3 flex gap-2">
          {['0.1', '0.5', '1'].map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => setAmount(chip)}
              className="min-h-9 flex-1 rounded-xl text-xs font-semibold tabular-nums"
              style={{ background: 'rgb(var(--tint) / 0.06)', color: 'var(--ink-2)' }}
            >
              {chip} QMS
            </button>
          ))}
        </div>
      </div>

      <dl className="space-y-2 rounded-2xl p-4 text-sm glass-inner" aria-live="polite">
        <Row label="You receive" value={quote ? `${formatTokens(quote.tokensOut)} ${info.symbol}` : '—'} strong />
        <Row label={`Minimum (${(slippageBps / 100).toFixed(2)}% slippage)`} value={quote ? `${formatTokens(minOut)} ${info.symbol}` : '—'} />
        <Row
          label="Trading fee"
          value={quote ? `${formatBps(quote.feeBps)} · ${formatQms(quote.feeQms, 4)} QMS` : '—'}
        />
        {quote && quote.refund > 0n && (
          <Row
            label="Capped at graduation, refunded"
            value={`${formatQms(quote.refund, 4)} QMS`}
            tone="warn"
          />
        )}
      </dl>

      {isConnected ? (
        <button
          onClick={() => void submit()}
          disabled={busy || !quote || quote.tokensOut === 0n || insufficient}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
          style={{ background: 'var(--success)', color: 'var(--on-solid)' }}
        >
          {busy && <Loader2 className="size-4 animate-spin" />}
          {label()}
        </button>
      ) : (
        <ConnectKitButton.Custom>
          {({ show }) => (
            <button onClick={show} className="min-h-12 w-full rounded-2xl text-sm font-semibold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
              Connect wallet to buy
            </button>
          )}
        </ConnectKitButton.Custom>
      )}
    </div>
  )
}
