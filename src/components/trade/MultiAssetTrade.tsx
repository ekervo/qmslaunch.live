import { useMemo, useState } from 'react'
import { useAccount, usePublicClient, useReadContract } from 'wagmi'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ConnectKitButton } from 'connectkit'
import { toast } from 'sonner'
import { erc20Abi, formatEther, formatUnits, parseUnits } from 'viem'
import { Loader2, RotateCcw } from 'lucide-react'
import type { TokenInfo } from '@/hooks/useTokens'
import { useAssetBalances } from '@/hooks/useExtQwap'
import { useTx } from '@/hooks/useTx'
import { QMS_CHAIN_ID } from '@/lib/chain'
import { isUserCancel, parseTxError } from '@/lib/errors'
import { formatTokens, sanitizeDecimal } from '@/lib/format'
import {
  GAS_RESERVE_WEI,
  clearSession,
  loadSession,
  quoteBuyLeg,
  quoteSellLeg,
  saveSession,
  spendable,
  type Session,
  type TradeTarget,
} from '@/lib/multiAsset'
import {
  buyLegOne,
  buyLegTwo,
  quoteBuyTrade,
  quoteSellSwap,
  sellLegOne,
  sellLegTwo,
  waitFinalized,
  type FlowContext,
  type StepId,
  type StepStatus,
} from '@/lib/multiAssetFlow'
import { getAsset, type Asset } from '@/lib/qwap'
import { loadPools, minAfterSlippage as minAfter, quoteRoutes } from '@/lib/qwapRouting'
import { Row } from '@/components/DetailRow'
import { AssetIcon } from './AssetIcon'
import { TxStepper, type StepView } from './TxStepper'

const QMS = getAsset('QMS')
const CURVE_SUPPLY = 800_000_000n * 10n ** 18n
const PERCENTS = [25, 50, 75, 100] as const

type Stage = 'input' | 'running1' | 'review' | 'running2' | 'done'
type StepState = Record<StepId, { status: StepStatus; hash?: string }>

const freshSteps = (): StepState => ({
  approve: { status: 'idle' },
  swap: { status: 'idle' },
  trade: { status: 'idle' },
  confirmed: { status: 'idle' },
  finalized: { status: 'idle' },
})

const fmt = (value: bigint, decimals: number, maxFraction = 6): string =>
  Number(formatUnits(value, decimals)).toLocaleString('en-US', { maximumFractionDigits: maxFraction })

const parse = (text: string, decimals: number): bigint | undefined => {
  if (!text || text === '.') return undefined
  try {
    const value = parseUnits(text, decimals)
    return value > 0n ? value : undefined
  } catch {
    return undefined
  }
}

interface MultiAssetTradeProps {
  info: TokenInfo
  tab: 'buy' | 'sell'
  asset: Asset
  slippageBps: number
  target: TradeTarget
  /** Called when a saved, unfinished trade is resumed so the panel can switch to its tab and asset. */
  onResume?: (session: Session) => void
}

/**
 * Buy or sell a launchpad token with USDC, USDT, WETH or WBTC. Two transactions, both signed by the user:
 * asset <-> native QMS on the external QWAP, then native QMS <-> token on the curve or the internal DEX.
 * Between them the real amount received is read from the receipt and the second leg is quoted again.
 */
export function MultiAssetTrade({ info, tab, asset, slippageBps, target, onResume }: MultiAssetTradeProps) {
  const { address, isConnected, chainId } = useAccount()
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  const queryClient = useQueryClient()
  const { send, phase } = useTx()
  const { data: balances } = useAssetBalances()
  const [amount, setAmount] = useState('')
  const [stageState, setStageState] = useState<Stage>('input')
  const [stepsState, setSteps] = useState<StepState>(freshSteps)
  const [receivedState, setReceived] = useState(0n)
  const [spendEdit, setSpendEdit] = useState<string | undefined>()
  const [error, setError] = useState<string>()
  const [result, setResult] = useState<{ text: string; hash: string }>()

  const inputDecimals = tab === 'buy' ? asset.decimals : 18
  const value = parse(amount, inputDecimals)
  const qmsBalance = balances?.QMS ?? 0n
  const assetBalance = balances?.[asset.symbol] ?? 0n
  const { data: tokenBalanceRaw } = useReadContract({
    address: info.token,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: QMS_CHAIN_ID,
    query: { enabled: Boolean(address), refetchInterval: 6_000 },
  })
  const tokenBalance = tokenBalanceRaw ?? 0n
  const sellable = target.kind === 'curve' ? CURVE_SUPPLY - info.curveTokensRemaining : tokenBalance
  const inputBalance = tab === 'buy' ? assetBalance : tokenBalance < sellable ? tokenBalance : sellable
  const insufficient = value !== undefined && value > (tab === 'buy' ? assetBalance : tokenBalance)
  const exceedsCurve = tab === 'sell' && target.kind === 'curve' && value !== undefined && value > sellable

  // A trade that finished its first transaction but not its second is kept in the browser.
  const pending = useMemo<Session | undefined>(() => {
    const session = address ? loadSession(address, info.token) : undefined
    return session?.status === 'leg1-done' ? session : undefined
    // `stageState` is a dependency so the saved trade is read again whenever a step finishes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, info.token, stageState])
  const restorable = pending && pending.direction === tab && pending.asset === asset.symbol ? pending : undefined
  const restoring = stageState === 'input' && restorable !== undefined
  const stage: Stage = restoring ? 'review' : stageState
  const received = restoring ? BigInt(restorable.received ?? '0') : receivedState
  const steps: StepState = restoring ? { ...freshSteps(), swap: { status: 'done' }, trade: { status: tab === 'sell' ? 'done' : 'idle' } } : stepsState

  const ctx = useMemo<FlowContext | undefined>(() => {
    if (!publicClient || !address) return undefined
    return {
      client: publicClient,
      account: address,
      send,
      info,
      target,
      asset,
      slippageBps,
      onStep: (step, status, detail) => setSteps((current) => ({ ...current, [step]: { status, hash: detail?.hash ?? current[step].hash } })),
    }
  }, [publicClient, address, send, info, target, asset, slippageBps])

  // Live preview of the whole trade before anything is signed.
  const preview = useQuery({
    queryKey: ['multi-asset-preview', tab, asset.symbol, info.token, info.version, target.kind, value?.toString(), slippageBps, address],
    enabled: Boolean(publicClient && value && !insufficient && !exceedsCurve && stage === 'input'),
    refetchInterval: 6_000,
    queryFn: async () => {
      if (!publicClient || !value) return undefined
      const account = address ?? '0x0000000000000000000000000000000000000001'
      const gasPrice = await publicClient.getGasPrice().catch(() => 0n)
      const pools = await loadPools(publicClient)
      if (tab === 'buy') {
        const [route] = await quoteRoutes(publicClient, asset, QMS, value, pools)
        if (!route) return undefined
        const minQms = minAfter(route.out, slippageBps)
        const [leg, legMin] = await Promise.all([
          quoteBuyLeg(publicClient, info, target, route.out, slippageBps, account),
          quoteBuyLeg(publicClient, info, target, minQms, slippageBps, account),
        ])
        if (!leg || !legMin) return undefined
        const gas = 60_000n + 130_000n * BigInt(route.hops) + 80_000n + 250_000n
        return { route, qms: route.out, minQms, out: leg.amountOut, minOut: legMin.minOut, fee: leg.fee, refund: leg.refund, networkFee: gasPrice * gas }
      }
      const first = await quoteSellLeg(publicClient, info, target, value, slippageBps, account)
      if (!first) return undefined
      const [route] = await quoteRoutes(publicClient, QMS, asset, first.minOut, pools)
      if (!route) return undefined
      const gas = 60_000n + 250_000n + 130_000n * BigInt(route.hops) + 80_000n
      return { route, qms: first.amountOut, minQms: first.minOut, out: route.out, minOut: minAfter(route.out, slippageBps), fee: first.fee, refund: 0n, networkFee: gasPrice * gas }
    },
  })

  const spendCap = spendable(received, qmsBalance)
  const spendText = spendEdit ?? formatEther(spendCap)
  const setSpendText = (text: string) => setSpendEdit(text)
  const spendValue = parse(spendText, 18)
  const review = useQuery({
    queryKey: ['multi-asset-review', tab, asset.symbol, info.token, target.kind, spendValue?.toString(), slippageBps],
    enabled: Boolean(publicClient && address && spendValue && stage === 'review'),
    refetchInterval: 6_000,
    queryFn: async () => {
      if (!ctx || !spendValue) return undefined
      if (tab === 'buy') {
        const leg = await quoteBuyTrade(ctx, spendValue)
        return leg ? { out: leg.amountOut, minOut: leg.minOut, fee: leg.fee, refund: leg.refund, route: undefined } : undefined
      }
      const route = await quoteSellSwap(ctx, spendValue)
      return route ? { out: route.out, minOut: minAfter(route.out, slippageBps), fee: `${route.feePct.toFixed(2)}%`, refund: 0n, route } : undefined
    },
  })

  const stepViews = (): StepView[] => {
    const order: Array<[StepId, string]> =
      tab === 'buy'
        ? [['approve', `Approve ${asset.symbol}`], ['swap', `Swap ${asset.symbol} to QMS`], ['trade', `Buy ${info.symbol}`]]
        : [['approve', `Approve ${info.symbol}`], ['trade', `Sell ${info.symbol} for QMS`], ['swap', `Swap QMS to ${asset.symbol}`]]
    const views: StepView[] = order.map(([id, label]) => ({ id, label, status: steps[id].status, hash: steps[id].hash }))
    // Approval is only listed when it is needed (or was just made).
    const visible = views.filter((view) => view.id !== 'approve' || view.status !== 'idle')
    return [...visible, { id: 'confirmed', label: 'Confirmed', status: steps.confirmed.status }, { id: 'finalized', label: 'Finalized', status: steps.finalized.status }]
  }

  const refreshData = async () => {
    await queryClient.invalidateQueries({ queryKey: ['asset-balances'] })
    await queryClient.invalidateQueries({ queryKey: ['token'] })
    await queryClient.invalidateQueries({ queryKey: ['tokens'] })
    await queryClient.invalidateQueries({ queryKey: ['dex-v2-pool'] })
  }

  const markFailure = (failure: unknown) => {
    setSteps((current) => {
      const next = { ...current }
      for (const key of Object.keys(next) as StepId[]) if (next[key].status === 'active') next[key] = { ...next[key], status: 'error' }
      return next
    })
    if (isUserCancel(failure)) {
      setError('You rejected the request in your wallet. Nothing was sent.')
    } else {
      const message = parseTxError(failure)
      setError(message)
      toast.error(message)
    }
  }

  const startFirstLeg = async () => {
    if (!ctx || !address || !value) return
    setError(undefined)
    setResult(undefined)
    setSteps(freshSteps())
    setStageState('running1')
    try {
      const { received: gained } = tab === 'buy' ? await buyLegOne(ctx, value) : await sellLegOne(ctx, value)
      const session: Session = {
        id: `${Date.now()}`,
        account: address,
        direction: tab,
        asset: asset.symbol,
        token: info.token,
        symbol: info.symbol,
        targetKind: target.kind,
        amountIn: value.toString(),
        received: gained.toString(),
        status: 'leg1-done',
        hashes: {},
        createdAt: Date.now(),
      }
      saveSession(session)
      setReceived(gained)
      setSpendEdit(undefined)
      await refreshData()
      setStageState('review')
    } catch (failure) {
      markFailure(failure)
      setStageState('input')
    }
  }

  const confirmSecondLeg = async () => {
    if (!ctx || !address || !spendValue) return
    setError(undefined)
    setStageState('running2')
    try {
      const done =
        tab === 'buy'
          ? await buyLegTwo(ctx, spendValue).then((leg) => ({ hash: leg.hash, blockNumber: leg.receipt.blockNumber, text: `${formatTokens(leg.tokens)} ${info.symbol}` }))
          : await sellLegTwo(ctx, spendValue).then((leg) => ({ hash: leg.hash, blockNumber: leg.receipt.blockNumber, text: `${fmt(leg.received, asset.decimals)} ${asset.symbol}` }))
      clearSession(address, info.token)
      setResult({ text: done.text, hash: done.hash })
      setSteps((current) => ({ ...current, confirmed: { status: 'done' }, finalized: { status: 'active' } }))
      setStageState('done')
      toast.success(`Trade confirmed: ${done.text}`)
      await refreshData()
      if (publicClient) {
        const finalized = await waitFinalized(publicClient, done.blockNumber)
        setSteps((current) => ({ ...current, finalized: { status: finalized ? 'done' : 'idle' } }))
      }
    } catch (failure) {
      markFailure(failure)
      setStageState('review')
    }
  }

  const resume = () => {
    if (!pending) return
    onResume?.(pending)
  }

  const reset = () => {
    setStageState('input')
    setSpendEdit(undefined)
    setAmount('')
    setSteps(freshSteps())
    setResult(undefined)
    setError(undefined)
  }

  const gasLow = qmsBalance < 2n * 10n ** 15n
  const label = () => {
    if (phase === 'switching') return 'Switching network...'
    if (phase === 'signing') return 'Confirm in wallet...'
    if (phase === 'confirming') return 'Confirming on QMS...'
    if (!value) return 'Enter an amount'
    if (insufficient) return `Insufficient ${tab === 'buy' ? asset.symbol : info.symbol} balance`
    if (exceedsCurve) return `Only ${formatTokens(sellable)} ${info.symbol} can be sold back`
    if (gasLow) return 'Not enough QMS for gas'
    if (!preview.data) return preview.isFetching ? 'Finding the best route...' : 'No route with enough liquidity'
    return tab === 'buy' ? `Swap ${asset.symbol} and buy ${info.symbol}` : `Sell ${info.symbol} for ${asset.symbol}`
  }

  const setPercent = (percent: number) => {
    const raw = (inputBalance * BigInt(percent)) / 100n
    setAmount(formatUnits(raw, inputDecimals))
  }

  const busy = phase !== 'idle' || stage === 'running1' || stage === 'running2'
  const wrongNetwork = isConnected && chainId !== QMS_CHAIN_ID

  const inputUnit = tab === 'buy' ? asset.symbol : info.symbol
  const route = stage === 'review' ? review.data?.route : preview.data?.route

  return (
    <div className="space-y-3">
      {pending && stage === 'input' && (pending.direction !== tab || pending.asset !== asset.symbol) && (
        <div role="status" className="rounded-2xl p-4 text-sm" style={{ background: 'var(--accent-soft)', border: '1px solid rgba(240,221,72,0.35)' }}>
          <p className="font-bold">Unfinished trade</p>
          <p className="mt-1 text-pretty" style={{ color: 'var(--muted)' }}>
            A previous {pending.direction} of {pending.symbol} with {pending.asset} finished its first transaction. {fmt(BigInt(pending.received ?? '0'), 18, 4)} QMS from it
            may still be in your wallet.
          </p>
          <button onClick={resume} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-xs font-bold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
            <RotateCcw className="size-3.5" /> Resume trade
          </button>
        </div>
      )}

      {(stage === 'input' || stage === 'running1') && (
        <div className="rounded-2xl p-4 glass-inner">
          <div className="flex items-center justify-between">
            <span className="label-caps">{tab === 'buy' ? `You pay (${asset.symbol})` : `You sell (${info.symbol})`}</span>
            <button
              type="button"
              disabled={!isConnected || busy}
              onClick={() => setPercent(100)}
              className="text-xs font-semibold disabled:opacity-40"
              style={{ color: 'var(--accent-text)' }}
            >
              {isConnected ? `Balance ${tab === 'buy' ? fmt(assetBalance, asset.decimals, 4) : formatTokens(tokenBalance)} · Max` : 'Connect for balance'}
            </button>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <input
              inputMode="decimal"
              value={amount}
              disabled={busy}
              onChange={(event) => {
                const next = sanitizeDecimal(event.target.value)
                if (next !== undefined) setAmount(next)
              }}
              placeholder="0.0"
              aria-label={`${inputUnit} amount`}
              className="display w-full min-w-0 bg-transparent text-3xl font-bold tabular-nums outline-none"
              style={{ color: 'var(--ink)' }}
            />
            {tab === 'buy' && <AssetIcon symbol={asset.symbol} size={28} />}
            <span className="text-sm font-semibold" style={{ color: 'var(--subtle)' }}>{inputUnit}</span>
          </div>
          <div className="mt-3 grid grid-cols-5 gap-2">
            {PERCENTS.map((percent) => (
              <button
                key={percent}
                type="button"
                disabled={!isConnected || busy}
                onClick={() => setPercent(percent)}
                className="min-h-9 rounded-xl text-xs font-semibold tabular-nums disabled:opacity-40"
                style={{ background: 'rgb(var(--tint) / 0.06)', color: 'var(--ink-2)' }}
              >
                {percent}%
              </button>
            ))}
            <button
              type="button"
              disabled={!isConnected || busy}
              onClick={() => setPercent(100)}
              className="min-h-9 rounded-xl text-xs font-bold disabled:opacity-40"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}
            >
              MAX
            </button>
          </div>
        </div>
      )}

      {stage === 'review' && (
        <div className="space-y-3">
          <div role="status" className="rounded-2xl p-4 text-sm" style={{ background: 'rgba(0,229,176,0.1)', border: '1px solid rgba(0,229,176,0.3)' }}>
            <p className="font-bold" style={{ color: 'var(--success)' }}>
              Step 1 finished: you now hold {fmt(received, 18, 4)} QMS from this trade
            </p>
            <p className="mt-1 text-pretty" style={{ color: 'var(--muted)' }}>
              {tab === 'buy' ? `Check the new quote, then confirm the purchase of ${info.symbol}.` : `Check the new quote, then confirm the swap to ${asset.symbol}.`} Only this amount can be used, and {fmt(GAS_RESERVE_WEI, 18, 2)} QMS stays in your
              wallet for gas.
            </p>
          </div>
          <div className="rounded-2xl p-4 glass-inner">
            <div className="flex items-center justify-between">
              <span className="label-caps">QMS to {tab === 'buy' ? `buy ${info.symbol} with` : `swap to ${asset.symbol}`}</span>
              <button type="button" onClick={() => setSpendText(formatEther(spendCap))} className="text-xs font-semibold" style={{ color: 'var(--accent-text)' }}>
                Up to {fmt(spendCap, 18, 4)} · Max
              </button>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <input
                inputMode="decimal"
                value={spendText}
                disabled={busy}
                onChange={(event) => {
                  const next = sanitizeDecimal(event.target.value)
                  if (next !== undefined) setSpendText(next)
                }}
                aria-label="QMS amount for the second transaction"
                className="display w-full min-w-0 bg-transparent text-3xl font-bold tabular-nums outline-none"
                style={{ color: 'var(--ink)' }}
              />
              <span className="text-sm font-semibold" style={{ color: 'var(--subtle)' }}>QMS</span>
            </div>
            <div className="mt-3 grid grid-cols-4 gap-2">
              {PERCENTS.map((percent) => (
                <button
                  key={percent}
                  type="button"
                  disabled={busy}
                  onClick={() => setSpendText(formatEther((spendCap * BigInt(percent)) / 100n))}
                  className="min-h-9 rounded-xl text-xs font-semibold"
                  style={{ background: 'rgb(var(--tint) / 0.06)', color: 'var(--ink-2)' }}
                >
                  {percent}%
                </button>
              ))}
            </div>
          </div>
          <dl className="space-y-2 rounded-2xl p-4 text-sm glass-inner" aria-live="polite">
            <Row label="You receive" value={review.data ? (tab === 'buy' ? `${formatTokens(review.data.out)} ${info.symbol}` : `${fmt(review.data.out, asset.decimals)} ${asset.symbol}`) : '—'} strong />
            <Row label={`Minimum (${(slippageBps / 100).toFixed(2)}% slippage)`} value={review.data ? (tab === 'buy' ? `${formatTokens(review.data.minOut)} ${info.symbol}` : `${fmt(review.data.minOut, asset.decimals)} ${asset.symbol}`) : '—'} />
            <Row label="Trading fee" value={review.data?.fee ?? '—'} />
            {review.data && review.data.refund > 0n ? <Row label="Capped at graduation, refunded" value={`${fmt(review.data.refund, 18, 4)} QMS`} tone="warn" /> : null}
            {route && <Row label="Route" value={route.symbols.join(' › ')} />}
            {route && <Row label="Price impact" value={`${route.priceImpactPct.toFixed(2)}%`} />}
          </dl>
        </div>
      )}

      {stage === 'input' && value !== undefined && !insufficient && !exceedsCurve && (
        <dl className="space-y-2 rounded-2xl p-4 text-sm glass-inner" aria-live="polite">
          {tab === 'buy' ? (
            <>
              <Row label="You receive (estimate)" value={preview.data ? `${formatTokens(preview.data.out)} ${info.symbol}` : '—'} strong />
              <Row label="Minimum received" value={preview.data ? `${formatTokens(preview.data.minOut)} ${info.symbol}` : '—'} />
              <Row label={`Via QMS (swap on QWAP)`} value={preview.data ? `≈ ${fmt(preview.data.qms, 18, 4)} QMS` : '—'} />
            </>
          ) : (
            <>
              <Row label="You receive (estimate)" value={preview.data ? `${fmt(preview.data.out, asset.decimals)} ${asset.symbol}` : '—'} strong />
              <Row label="Minimum received" value={preview.data ? `${fmt(preview.data.minOut, asset.decimals)} ${asset.symbol}` : '—'} />
              <Row label="Via QMS (curve or pool sale)" value={preview.data ? `≈ ${fmt(preview.data.qms, 18, 4)} QMS` : '—'} />
            </>
          )}
          {route && <Row label="QWAP route" value={route.symbols.join(' › ')} />}
          {route && <Row label="Price impact (QWAP)" value={`${route.priceImpactPct.toFixed(2)}%`} />}
          {preview.data && <Row label="Fees" value={`QWAP ${route?.feePct.toFixed(2)}% + ${preview.data.fee}`} />}
          {preview.data && <Row label="Network fee (estimate, 2 to 3 transactions)" value={`≈ ${fmt(preview.data.networkFee, 18, 5)} QMS`} />}
          {preview.data && preview.data.refund > 0n ? <Row label="Capped at graduation, refunded" value={`${fmt(preview.data.refund, 18, 4)} QMS`} tone="warn" /> : null}
          <Row label="Slippage" value={`${(slippageBps / 100).toFixed(2)}% per step, 20 min deadline`} />
        </dl>
      )}

      {stage !== 'input' && <TxStepper steps={stepViews()} />}

      {error && (
        <p role="alert" className="rounded-2xl p-3 text-sm text-pretty" style={{ background: 'rgba(155,50,29,0.12)', color: 'var(--danger)', border: '1px solid rgba(155,50,29,0.35)' }}>
          {error}
        </p>
      )}

      {stage === 'done' && result && (
        <div className="rounded-2xl p-4 text-sm" style={{ background: 'rgba(0,229,176,0.1)', border: '1px solid rgba(0,229,176,0.3)' }}>
          <p className="font-bold" style={{ color: 'var(--success)' }}>Done: you received {result.text}</p>
          <button onClick={reset} className="mt-3 inline-flex min-h-10 items-center rounded-full px-4 text-xs font-bold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
            New trade
          </button>
        </div>
      )}

      {!isConnected ? (
        <ConnectKitButton.Custom>
          {({ show }) => (
            <button onClick={show} className="min-h-12 w-full rounded-2xl text-sm font-semibold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
              Connect wallet to trade
            </button>
          )}
        </ConnectKitButton.Custom>
      ) : stage === 'input' || stage === 'running1' ? (
        <button
          onClick={() => void startFirstLeg()}
          disabled={busy || !preview.data || insufficient || exceedsCurve || gasLow || !value}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
          style={{ background: tab === 'buy' ? 'var(--success)' : 'var(--danger)', color: 'var(--on-solid)' }}
        >
          {busy && <Loader2 className="size-4 animate-spin" />}
          {wrongNetwork && !busy ? 'Switch network and trade' : label()}
        </button>
      ) : stage === 'review' || stage === 'running2' ? (
        <button
          onClick={() => void confirmSecondLeg()}
          disabled={busy || !review.data || !spendValue || spendValue > spendCap}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40"
          style={{ background: 'var(--success)', color: 'var(--on-solid)' }}
        >
          {busy && <Loader2 className="size-4 animate-spin" />}
          {phase === 'signing' ? 'Confirm in wallet...' : phase === 'confirming' ? 'Confirming on QMS...' : spendValue && spendValue > spendCap ? 'More than you received' : tab === 'buy' ? `Confirm: buy ${info.symbol}` : `Confirm: swap to ${asset.symbol}`}
        </button>
      ) : null}
    </div>
  )
}
