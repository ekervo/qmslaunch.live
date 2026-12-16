import { useState } from 'react'
import { useAccount, usePublicClient, useReadContract } from 'wagmi'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { encodeFunctionData, erc20Abi, formatEther } from 'viem'
import { ConnectKitButton } from 'connectkit'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import type { TokenInfo } from '@/hooks/useTokens'
import { useTx } from '@/hooks/useTx'
import { LAUNCHPAD_ADDRESS, QMS_CHAIN_ID, explorerTx } from '@/lib/chain'
import { launchpadAbi } from '@/lib/launchpadAbi'
import { isUserCancel, parseTxError } from '@/lib/errors'
import { applySlippage, formatBps, formatQms, formatTokens, parseInputAmount, sanitizeDecimal } from '@/lib/format'
import { Row } from './DetailRow'

const CURVE_SUPPLY = 800_000_000n * 10n ** 18n

interface SellFormProps {
  info: TokenInfo
  slippageBps: number
}

export function SellForm({ info, slippageBps }: SellFormProps) {
  const { address, isConnected } = useAccount()
  const queryClient = useQueryClient()
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  const { send, phase, busy } = useTx()
  const [amount, setAmount] = useState('')
  const [step, setStep] = useState<'approve' | 'sell' | undefined>()
  const tokens = parseInputAmount(amount)

  const { data: balance } = useReadContract({
    address: info.token,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: QMS_CHAIN_ID,
    query: { enabled: Boolean(address), refetchInterval: 4_000 },
  })
  const { data: allowance } = useReadContract({
    address: info.token,
    abi: erc20Abi,
    functionName: 'allowance',
    args: address && LAUNCHPAD_ADDRESS ? [address, LAUNCHPAD_ADDRESS] : undefined,
    chainId: QMS_CHAIN_ID,
    query: { enabled: Boolean(address && LAUNCHPAD_ADDRESS), refetchInterval: 4_000 },
  })

  const sellable = CURVE_SUPPLY - info.curveTokensRemaining
  const exceedsBalance = Boolean(tokens && balance !== undefined && tokens > balance)
  const exceedsCurve = Boolean(tokens && tokens > sellable)

  const { data: quote, isFetching } = useQuery({
    queryKey: ['quote-sell', info.token, tokens?.toString()],
    enabled: Boolean(publicClient && LAUNCHPAD_ADDRESS && tokens && !exceedsCurve),
    refetchInterval: 4_000,
    queryFn: async () => {
      if (!publicClient || !LAUNCHPAD_ADDRESS || !tokens) return undefined
      const [qmsOut, feeQms, feeBps] = await publicClient.readContract({
        address: LAUNCHPAD_ADDRESS,
        abi: launchpadAbi,
        functionName: 'quoteSell',
        args: [info.token, tokens],
      })
      return { qmsOut, feeQms, feeBps }
    },
  })

  const minOut = quote ? applySlippage(quote.qmsOut, slippageBps) : 0n

  const setPercent = (percent: bigint) => {
    if (balance === undefined) return
    const max = balance < sellable ? balance : sellable
    setAmount(formatEther((max * percent) / 100n))
  }

  const submit = async () => {
    if (!LAUNCHPAD_ADDRESS || !tokens || !quote || quote.qmsOut === 0n) return
    try {
      if ((allowance ?? 0n) < tokens) {
        setStep('approve')
        await send({
          to: info.token,
          data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [LAUNCHPAD_ADDRESS, tokens] }),
        })
      }
      setStep('sell')
      const receipt = await send({
        to: LAUNCHPAD_ADDRESS,
        data: encodeFunctionData({ abi: launchpadAbi, functionName: 'sell', args: [info.token, tokens, minOut] }),
      })
      toast.success(`Sold ${info.symbol}`, {
        action: { label: 'View tx', onClick: () => window.open(explorerTx(receipt.transactionHash), '_blank', 'noopener') },
      })
      setAmount('')
      await queryClient.invalidateQueries()
    } catch (error) {
      if (!isUserCancel(error)) toast.error(parseTxError(error))
    } finally {
      setStep(undefined)
    }
  }

  const needsApproval = Boolean(tokens && (allowance ?? 0n) < tokens)

  const label = () => {
    if (phase === 'switching') return 'Switching network...'
    if (phase === 'signing') return step === 'approve' ? `Approve ${info.symbol} in wallet...` : 'Confirm sale in wallet...'
    if (phase === 'confirming') return step === 'approve' ? 'Confirming approval...' : 'Confirming on QMS...'
    if (!tokens) return 'Enter an amount'
    if (exceedsBalance) return `Insufficient ${info.symbol}`
    if (exceedsCurve) return 'More than the curve has sold'
    if (!quote || quote.qmsOut === 0n) return isFetching ? 'Getting quote...' : 'Cannot sell this amount'
    return needsApproval ? `Approve and sell ${info.symbol}` : `Sell ${info.symbol}`
  }

  return (
    <div className="space-y-3">
      <div className="rounded-2xl p-4 glass-inner">
        <div className="flex items-center justify-between">
          <span className="label-caps">You sell</span>
          <span className="text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>
            {balance !== undefined ? `Balance ${formatTokens(balance)} ${info.symbol}` : 'Connect for balance'}
          </span>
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
            aria-label={`${info.symbol} amount to sell`}
            className="display w-full bg-transparent text-3xl font-bold tabular-nums outline-none"
            style={{ color: 'var(--ink)' }}
          />
          <span className="text-sm font-semibold" style={{ color: 'var(--subtle)' }}>{info.symbol}</span>
        </div>
        <div className="mt-3 flex gap-2">
          {[25n, 50n, 75n, 100n].map((percent) => (
            <button
              key={percent.toString()}
              type="button"
              disabled={balance === undefined}
              onClick={() => setPercent(percent)}
              className="min-h-9 flex-1 rounded-xl text-xs font-semibold disabled:opacity-40"
              style={{ background: 'rgb(var(--tint) / 0.06)', color: 'var(--ink-2)' }}
            >
              {percent === 100n ? 'Max' : `${percent}%`}
            </button>
          ))}
        </div>
      </div>

      <dl className="space-y-2 rounded-2xl p-4 text-sm glass-inner" aria-live="polite">
        <Row label="You receive" value={quote ? `${formatQms(quote.qmsOut, 4)} QMS` : '—'} strong />
        <Row label={`Minimum (${(slippageBps / 100).toFixed(2)}% slippage)`} value={quote ? `${formatQms(minOut, 4)} QMS` : '—'} />
        <Row label="Trading fee" value={quote ? `${formatBps(quote.feeBps)} · ${formatQms(quote.feeQms, 4)} QMS` : '—'} />
      </dl>

      {isConnected ? (
        <button
          onClick={() => void submit()}
          disabled={busy || !quote || quote.qmsOut === 0n || exceedsBalance || exceedsCurve}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
          style={{ background: 'var(--danger)', color: 'var(--on-solid)' }}
        >
          {busy && <Loader2 className="size-4 animate-spin" />}
          {label()}
        </button>
      ) : (
        <ConnectKitButton.Custom>
          {({ show }) => (
            <button onClick={show} className="min-h-12 w-full rounded-2xl text-sm font-semibold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
              Connect wallet to sell
            </button>
          )}
        </ConnectKitButton.Custom>
      )}
    </div>
  )
}
