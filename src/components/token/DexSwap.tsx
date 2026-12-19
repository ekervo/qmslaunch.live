import { useState } from 'react'
import { useAccount, useBalance, usePublicClient, useReadContract } from 'wagmi'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { encodeFunctionData, erc20Abi, formatEther } from 'viem'
import { ConnectKitButton } from 'connectkit'
import { toast } from 'sonner'
import { ExternalLink, Loader2, Lock } from 'lucide-react'
import { Row } from '@/components/DetailRow'
import { dexConfigured, type DexPool } from '@/hooks/useDexPool'
import type { TokenInfo } from '@/hooks/useTokens'
import { useTx } from '@/hooks/useTx'
import { QMS_CHAIN_ID, explorerAddress, explorerTx } from '@/lib/chain'
import { routerV2Abi } from '@/lib/dexV2Abi'
import { isUserCancel, parseTxError } from '@/lib/errors'
import { applySlippage, formatQms, formatTokens, parseInputAmount, sanitizeDecimal, shortAddress } from '@/lib/format'

export const DEX_SWAP_PENDING_MESSAGE = 'Graduated DEX Swap pending Router V2 upgrade'

const GAS_RESERVE = 5n * 10n ** 16n // keep 0.05 QMS for gas when using Max
const DEADLINE_SECONDS = 20 * 60

/** Unix deadline for a swap, 20 minutes from the moment the transaction is built. */
function swapDeadline(): bigint {
  return BigInt(Math.floor(Date.now() / 1000) + DEADLINE_SECONDS)
}

/** Why the swap is off for this token: the new DEX is missing, or the token's liquidity is in the legacy pool. */
export function DexSwapPending({ info, pool }: { info: TokenInfo; pool: DexPool | undefined }) {
  const detail =
    info.version === 1
      ? `${info.symbol} was launched on Launchpad V1, whose graduation liquidity sits in the legacy QWAP pool. That pool has no swap function, and V1 tokens are not routed to the new DEX.`
      : !dexConfigured
        ? `${info.symbol} graduated, but the new DEX is not configured on this deployment.`
        : pool
          ? `${info.symbol}'s pool holds no liquidity yet.`
          : `Swapping is not available for ${info.symbol} right now.`
  return (
    <div className="space-y-3">
      <div role="status" className="flex items-start gap-3 rounded-2xl p-4 text-sm" style={{ background: 'var(--accent-soft)', border: '1px solid rgba(240,221,72,0.35)' }}>
        <Lock className="mt-0.5 size-4 shrink-0" style={{ color: 'var(--accent-text)' }} aria-hidden="true" />
        <div>
          <p className="font-bold">{DEX_SWAP_PENDING_MESSAGE}</p>
          <p className="mt-1 text-pretty" style={{ color: 'var(--muted)' }}>
            {detail}
          </p>
        </div>
      </div>
      <a
        className="mono inline-flex items-center gap-1 text-sm underline underline-offset-2"
        style={{ color: 'var(--muted)' }}
        href={explorerAddress(info.pair)}
        target="_blank"
        rel="noopener noreferrer"
      >
        Legacy pair {shortAddress(info.pair)} <ExternalLink className="size-3" />
      </a>
      <button
        disabled
        aria-disabled="true"
        className="min-h-12 w-full cursor-not-allowed rounded-2xl px-4 text-sm font-semibold opacity-50"
        style={{ background: 'rgb(var(--tint) / 0.1)', color: 'var(--ink)', border: '1px solid var(--border)' }}
      >
        {DEX_SWAP_PENDING_MESSAGE}
      </button>
    </div>
  )
}

interface DexSwapProps {
  info: TokenInfo
  pool: DexPool
  tab: 'buy' | 'sell'
  slippageBps: number
}

/** Real swaps on the UniswapV2-compatible router: native QMS to token, and token back to native QMS. */
export function DexSwap({ info, pool, tab, slippageBps }: DexSwapProps) {
  const { address, isConnected } = useAccount()
  const queryClient = useQueryClient()
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  const { send, phase, busy } = useTx()
  const [amount, setAmount] = useState('')
  const [step, setStep] = useState<'approve' | 'swap' | undefined>()
  const isBuy = tab === 'buy'
  const value = parseInputAmount(amount)
  const path = isBuy ? [pool.wqms, info.token] : [info.token, pool.wqms]

  const { data: qmsBalance } = useBalance({ address, chainId: QMS_CHAIN_ID, query: { enabled: isConnected, refetchInterval: 5_000 } })
  const { data: tokenBalance } = useReadContract({
    address: info.token,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: QMS_CHAIN_ID,
    query: { enabled: Boolean(address), refetchInterval: 5_000 },
  })
  const { data: allowance } = useReadContract({
    address: info.token,
    abi: erc20Abi,
    functionName: 'allowance',
    args: address ? [address, pool.router] : undefined,
    chainId: QMS_CHAIN_ID,
    query: { enabled: Boolean(address) && !isBuy, refetchInterval: 5_000 },
  })

  const { data: quote, isFetching } = useQuery({
    queryKey: ['dex-quote', pool.router, tab, info.token, value?.toString()],
    enabled: Boolean(publicClient && value),
    refetchInterval: 5_000,
    queryFn: async () => {
      if (!publicClient || !value) return undefined
      const amounts = await publicClient.readContract({ address: pool.router, abi: routerV2Abi, functionName: 'getAmountsOut', args: [value, path] })
      return amounts[amounts.length - 1] ?? 0n
    },
  })

  const minOut = quote ? applySlippage(quote, slippageBps) : 0n
  const reserveIn = isBuy ? pool.qms : pool.tokens
  const reserveOut = isBuy ? pool.tokens : pool.qms
  // Price impact against the pool's spot price. It includes the 0.3% pool fee.
  const impact =
    quote && value && reserveIn > 0n && reserveOut > 0n
      ? Math.max(0, 1 - Number(quote) / ((Number(value) * Number(reserveOut)) / Number(reserveIn)))
      : undefined
  const balance = isBuy ? qmsBalance?.value : tokenBalance
  const insufficient = Boolean(value && balance !== undefined && value > balance)
  const needsApproval = !isBuy && Boolean(value && allowance !== undefined && allowance < value)

  const submit = async () => {
    if (!value || !quote || quote === 0n || !address) return
    const action = (hash: string) => ({ label: 'View tx', onClick: () => window.open(explorerTx(hash), '_blank', 'noopener') })
    try {
      if (needsApproval) {
        setStep('approve')
        const approval = await send({ to: info.token, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [pool.router, value] }) })
        toast.success(`${info.symbol} approved for swapping`, { action: action(approval.transactionHash) })
        await queryClient.invalidateQueries()
      }
      setStep('swap')
      const receipt = await send(
        isBuy
          ? {
              to: pool.router,
              value,
              data: encodeFunctionData({ abi: routerV2Abi, functionName: 'swapExactETHForTokens', args: [minOut, path, address, swapDeadline()] }),
            }
          : {
              to: pool.router,
              data: encodeFunctionData({ abi: routerV2Abi, functionName: 'swapExactTokensForETH', args: [value, minOut, path, address, swapDeadline()] }),
            },
      )
      toast.success(isBuy ? `Bought ${info.symbol}` : `Sold ${info.symbol}`, { action: action(receipt.transactionHash) })
      setAmount('')
      await queryClient.invalidateQueries()
    } catch (error) {
      if (!isUserCancel(error)) toast.error(parseTxError(error))
    } finally {
      setStep(undefined)
    }
  }

  const label = () => {
    if (phase === 'switching') return 'Switching network...'
    if (phase === 'signing') return step === 'approve' ? 'Approve in wallet...' : 'Confirm in wallet...'
    if (phase === 'confirming') return step === 'approve' ? 'Confirming approval...' : 'Confirming on QMS...'
    if (!value) return 'Enter an amount'
    if (insufficient) return isBuy ? 'Insufficient QMS balance' : `Insufficient ${info.symbol} balance`
    if (!quote || quote === 0n) return isFetching ? 'Getting quote...' : 'Cannot swap this amount'
    if (needsApproval) return `Approve ${info.symbol}, then sell`
    return isBuy ? `Buy ${info.symbol}` : `Sell ${info.symbol}`
  }

  const setMax = () => {
    if (isBuy) {
      if (qmsBalance) setAmount(formatEther(qmsBalance.value > GAS_RESERVE ? qmsBalance.value - GAS_RESERVE : 0n))
    } else if (tokenBalance !== undefined) {
      setAmount(formatEther(tokenBalance))
    }
  }

  return (
    <div className="space-y-3">
      <div className="rounded-2xl p-4 glass-inner">
        <div className="flex items-center justify-between">
          <span className="label-caps">{isBuy ? 'You pay' : `You sell`}</span>
          <button type="button" onClick={setMax} disabled={balance === undefined} className="text-xs font-semibold disabled:opacity-40" style={{ color: 'var(--accent-text)' }}>
            {balance !== undefined ? `Balance ${isBuy ? formatQms(balance, 3) : formatTokens(balance)} · Max` : 'Connect for balance'}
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
            aria-label={isBuy ? 'QMS amount to spend' : `${info.symbol} amount to sell`}
            className="display w-full bg-transparent text-3xl font-bold tabular-nums outline-none"
            style={{ color: 'var(--ink)' }}
          />
          <span className="text-sm font-semibold" style={{ color: 'var(--subtle)' }}>{isBuy ? 'QMS' : info.symbol}</span>
        </div>
        <div className="mt-3 flex gap-2">
          {isBuy
            ? ['0.1', '0.5', '1'].map((chip) => (
                <button key={chip} type="button" onClick={() => setAmount(chip)} className="min-h-9 flex-1 rounded-xl text-xs font-semibold tabular-nums" style={{ background: 'rgb(var(--tint) / 0.06)', color: 'var(--ink-2)' }}>
                  {chip} QMS
                </button>
              ))
            : [25, 50, 75, 100].map((percent) => (
                <button
                  key={percent}
                  type="button"
                  disabled={tokenBalance === undefined}
                  onClick={() => tokenBalance !== undefined && setAmount(formatEther((tokenBalance * BigInt(percent)) / 100n))}
                  className="min-h-9 flex-1 rounded-xl text-xs font-semibold disabled:opacity-40"
                  style={{ background: 'rgb(var(--tint) / 0.06)', color: 'var(--ink-2)' }}
                >
                  {percent}%
                </button>
              ))}
        </div>
      </div>

      <dl className="space-y-2 rounded-2xl p-4 text-sm glass-inner" aria-live="polite">
        <Row label="You receive" value={quote ? (isBuy ? `${formatTokens(quote)} ${info.symbol}` : `${formatQms(quote, 4)} QMS`) : '—'} strong />
        <Row
          label={`Minimum (${(slippageBps / 100).toFixed(2)}% slippage)`}
          value={quote ? (isBuy ? `${formatTokens(minOut)} ${info.symbol}` : `${formatQms(minOut, 4)} QMS`) : '—'}
        />
        <Row label="Pool fee" value="0.30%" />
        <Row
          label="Price impact"
          value={impact === undefined ? '—' : `${(impact * 100).toFixed(2)}%`}
          tone={impact !== undefined && impact >= 0.05 ? 'warn' : undefined}
        />
        <Row label="Pool liquidity" value={`${formatQms(pool.qms, 2)} QMS · ${formatTokens(pool.tokens)} ${info.symbol}`} />
      </dl>

      {isConnected ? (
        <button
          onClick={() => void submit()}
          disabled={busy || !quote || quote === 0n || insufficient}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
          style={{ background: isBuy ? 'var(--success)' : 'var(--danger)', color: 'var(--on-solid)' }}
        >
          {busy && <Loader2 className="size-4 animate-spin" />}
          {label()}
        </button>
      ) : (
        <ConnectKitButton.Custom>
          {({ show }) => (
            <button onClick={show} className="min-h-12 w-full rounded-2xl text-sm font-semibold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
              Connect wallet to swap
            </button>
          )}
        </ConnectKitButton.Custom>
      )}

      <a
        className="mono inline-flex items-center gap-1 text-xs underline underline-offset-2"
        style={{ color: 'var(--subtle)' }}
        href={explorerAddress(pool.pair)}
        target="_blank"
        rel="noopener noreferrer"
      >
        QWAP pool {shortAddress(pool.pair)} <ExternalLink className="size-3" />
      </a>
    </div>
  )
}
