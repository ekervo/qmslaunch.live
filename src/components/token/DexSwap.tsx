import { useState } from 'react'
import { useAccount, useBalance, usePublicClient, useReadContract } from 'wagmi'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { encodeFunctionData, erc20Abi, formatEther, type Address } from 'viem'
import { ConnectKitButton } from 'connectkit'
import { toast } from 'sonner'
import { ExternalLink, Loader2 } from 'lucide-react'
import type { TokenInfo } from '@/hooks/useTokens'
import { useTx } from '@/hooks/useTx'
import { LAUNCHPAD_ADDRESS, QMS_CHAIN_ID, explorerAddress, explorerTx } from '@/lib/chain'
import { launchpadAbi } from '@/lib/launchpadAbi'
import { pairAbi, routerAbi } from '@/lib/dexAbi'
import { isUserCancel, parseTxError } from '@/lib/errors'
import { applySlippage, formatQms, formatTokens, parseInputAmount, sanitizeDecimal, shortAddress } from '@/lib/format'
import { Row } from '@/components/DetailRow'

/** Unix deadline `seconds` from now, for router swaps. */
function deadlineIn(seconds: number): bigint {
  return BigInt(Math.floor(Date.now() / 1000) + seconds)
}

interface DexSwapProps {
  info: TokenInfo
  tab: 'buy' | 'sell'
  slippageBps: number
}

/** Post-graduation swap through the QWAP router (UniswapV2-style). */
export function DexSwap({ info, tab, slippageBps }: DexSwapProps) {
  const { address, isConnected } = useAccount()
  const queryClient = useQueryClient()
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  const { send, phase, busy } = useTx()
  const [amount, setAmount] = useState('')
  const [step, setStep] = useState<'approve' | 'swap' | undefined>()
  const value = parseInputAmount(amount)

  const { data: route } = useQuery({
    queryKey: ['dex-route', info.token],
    enabled: Boolean(publicClient && LAUNCHPAD_ADDRESS),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      if (!publicClient || !LAUNCHPAD_ADDRESS) return undefined
      const router = await publicClient.readContract({ address: LAUNCHPAD_ADDRESS, abi: launchpadAbi, functionName: 'qwapRouter' })
      const weth = await publicClient.readContract({ address: router, abi: routerAbi, functionName: 'WETH' })
      return { router, weth }
    },
  })

  const { data: reserves } = useQuery({
    queryKey: ['dex-reserves', info.pair],
    enabled: Boolean(publicClient),
    refetchInterval: 6_000,
    queryFn: async () => {
      if (!publicClient) return undefined
      const [pairReserves, token0] = await Promise.all([
        publicClient.readContract({ address: info.pair, abi: pairAbi, functionName: 'getReserves' }),
        publicClient.readContract({ address: info.pair, abi: pairAbi, functionName: 'token0' }),
      ])
      const tokenIsZero = token0.toLowerCase() === info.token.toLowerCase()
      return { token: tokenIsZero ? pairReserves[0] : pairReserves[1], qms: tokenIsZero ? pairReserves[1] : pairReserves[0] }
    },
  })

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
    args: address && route ? [address, route.router] : undefined,
    chainId: QMS_CHAIN_ID,
    query: { enabled: Boolean(address && route), refetchInterval: 5_000 },
  })

  const { data: quote, isFetching } = useQuery({
    queryKey: ['dex-quote', info.token, tab, value?.toString()],
    enabled: Boolean(publicClient && route && value),
    refetchInterval: 5_000,
    queryFn: async () => {
      if (!publicClient || !route || !value) return undefined
      const path: Address[] = tab === 'buy' ? [route.weth, info.token] : [info.token, route.weth]
      const amounts = await publicClient.readContract({ address: route.router, abi: routerAbi, functionName: 'getAmountsOut', args: [value, path] })
      return amounts[amounts.length - 1]
    },
  })

  const minOut = quote ? applySlippage(quote, slippageBps) : 0n
  const balance = tab === 'buy' ? qmsBalance?.value : tokenBalance
  const insufficient = Boolean(value && balance !== undefined && value > balance)
  const unit = tab === 'buy' ? 'QMS' : info.symbol
  const outUnit = tab === 'buy' ? info.symbol : 'QMS'
  const fmtOut = (amountOut: bigint) => (tab === 'buy' ? formatTokens(amountOut) : formatQms(amountOut, 4))

  const submit = async () => {
    if (!route || !address || !value || !quote) return
    const deadline = deadlineIn(20 * 60)
    try {
      let receipt
      if (tab === 'buy') {
        setStep('swap')
        receipt = await send({
          to: route.router,
          value,
          data: encodeFunctionData({ abi: routerAbi, functionName: 'swapExactETHForTokens', args: [minOut, [route.weth, info.token], address, deadline] }),
        })
      } else {
        if ((allowance ?? 0n) < value) {
          setStep('approve')
          await send({ to: info.token, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [route.router, value] }) })
        }
        setStep('swap')
        receipt = await send({
          to: route.router,
          data: encodeFunctionData({ abi: routerAbi, functionName: 'swapExactTokensForETH', args: [value, minOut, [info.token, route.weth], address, deadline] }),
        })
      }
      toast.success(tab === 'buy' ? `Bought ${info.symbol} on QWAP` : `Sold ${info.symbol} on QWAP`, {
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

  const label = () => {
    if (phase === 'switching') return 'Switching network...'
    if (phase === 'signing') return step === 'approve' ? `Approve ${info.symbol} in wallet...` : 'Confirm in wallet...'
    if (phase === 'confirming') return step === 'approve' ? 'Confirming approval...' : 'Confirming on QMS...'
    if (!value) return 'Enter an amount'
    if (insufficient) return `Insufficient ${unit}`
    if (!quote) return isFetching ? 'Getting quote...' : 'No route for this amount'
    return tab === 'buy' ? `Buy ${info.symbol}` : (allowance ?? 0n) < value ? `Approve and sell ${info.symbol}` : `Sell ${info.symbol}`
  }

  const unitPrice = quote && value && quote > 0n ? (tab === 'buy' ? Number(formatEther(value)) / Number(formatEther(quote)) : Number(formatEther(quote)) / Number(formatEther(value))) : undefined

  return (
    <div className="space-y-3">
      <div className="rounded-2xl p-3 text-xs" style={{ background: 'rgba(0,229,176,0.1)', border: '1px solid rgba(0,229,176,0.28)' }}>
        <div className="flex items-center justify-between">
          <span className="label-caps" style={{ color: 'var(--success)' }}>QWAP pair</span>
          <span className="label-caps" style={{ color: 'var(--success)' }}>Liquidity</span>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <a href={explorerAddress(info.pair)} target="_blank" rel="noopener noreferrer" className="mono flex items-center gap-1">
            {shortAddress(info.pair)} <ExternalLink className="size-3" />
          </a>
          <span className="font-semibold tabular-nums">
            {reserves ? `${formatQms(reserves.qms, 2)} QMS / ${formatTokens(reserves.token)} ${info.symbol}` : '...'}
          </span>
        </div>
      </div>

      <div className="rounded-2xl p-4 glass-inner">
        <div className="flex items-center justify-between">
          <span className="label-caps">You pay</span>
          <button
            type="button"
            disabled={balance === undefined}
            onClick={() => balance !== undefined && setAmount(formatEther(tab === 'buy' && balance > 5n * 10n ** 16n ? balance - 5n * 10n ** 16n : balance))}
            className="text-xs font-semibold disabled:opacity-40"
            style={{ color: 'var(--accent-hover)' }}
          >
            {balance !== undefined ? `Balance ${tab === 'buy' ? formatQms(balance, 3) : formatTokens(balance)} · Max` : 'Balance: -'}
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
            aria-label={`${unit} amount to swap`}
            className="display w-full bg-transparent text-3xl font-bold tabular-nums outline-none"
          />
          <span className="text-sm font-semibold" style={{ color: 'var(--subtle)' }}>{unit}</span>
        </div>
      </div>

      <dl className="space-y-2 rounded-2xl p-4 text-sm glass-inner" aria-live="polite">
        <Row label="You receive" value={quote ? `${fmtOut(quote)} ${outUnit}` : '-'} strong />
        <Row label="Unit price" value={unitPrice ? `${unitPrice.toPrecision(4)} QMS` : '-'} />
        <Row label={`Minimum received (${(slippageBps / 100).toFixed(2)}%)`} value={quote ? `${fmtOut(minOut)} ${outUnit}` : '-'} />
        <Row label="Route" value="QWAP router" />
      </dl>

      {isConnected ? (
        <button
          onClick={() => void submit()}
          disabled={busy || !quote || insufficient}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold transition-transform hover:scale-[1.01] disabled:cursor-not-allowed disabled:opacity-40"
          style={{ background: tab === 'buy' ? 'var(--success)' : 'var(--danger)', color: 'var(--on-solid)' }}
        >
          {busy && <Loader2 className="size-4 animate-spin" />}
          {label()}
        </button>
      ) : (
        <ConnectKitButton.Custom>
          {({ show }) => (
            <button onClick={show} className="min-h-12 w-full rounded-2xl text-sm font-semibold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
              Connect wallet
            </button>
          )}
        </ConnectKitButton.Custom>
      )}
      <p className="text-center text-xs text-pretty" style={{ color: 'var(--subtle)' }}>
        Graduated. Trading on QWAP. Receive {info.symbol} instantly.
      </p>
    </div>
  )
}
