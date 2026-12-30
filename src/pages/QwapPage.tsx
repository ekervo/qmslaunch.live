import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAccount, usePublicClient } from 'wagmi'
import { ConnectKitButton } from 'connectkit'
import { ArrowDownUp, ArrowRightLeft, Loader2, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { formatUnits, parseUnits, type Address } from 'viem'
import { QuantumBackground } from '@/components/QuantumBackground'
import { SlippageControl } from '@/components/SlippageControl'
import { stageOf } from '@/components/StatusBadge'
import { SwapBox } from '@/components/swap/SwapBox'
import { TokenSelectModal, type Pick } from '@/components/swap/TokenSelectModal'
import { clearResume, loadResume, useSwapRunner } from '@/components/swap/useSwapRunner'
import { TxStepper } from '@/components/trade/TxStepper'
import { Row } from '@/components/DetailRow'
import { useDexPool } from '@/hooks/useDexPool'
import { useAssetBalances, useAvailableAssets } from '@/hooks/useExtQwap'
import { useMyHoldings } from '@/hooks/useMyActivity'
import { useUsdPrices } from '@/hooks/useMoney'
import { useTokenMetadata, useTokensMetadata } from '@/hooks/useTokenMetadata'
import { useTokenInfo, useTokenList, type TokenInfo } from '@/hooks/useTokens'
import { QMS_CHAIN_ID } from '@/lib/chain'
import { GAS_RESERVE_WEI, spendable, type TradeTarget } from '@/lib/multiAsset'
import { ASSETS, type Asset } from '@/lib/qwap'
import { Link } from '@/lib/router'
import { endpointDecimals, endpointSymbol, isQmsEndpoint, legGas, planLegs, quoteLeg, quotePlan, type Endpoint, type PlanQuote } from '@/lib/swapPlan'

const CURVE_SUPPLY = 800_000_000n * 10n ** 18n
const ZERO = '0x0000000000000000000000000000000000000001' as Address

const trimAmount = (value: bigint, decimals: number) => {
  const text = formatUnits(value, decimals)
  const [whole, fraction = ''] = text.split('.')
  const digits = whole === '0' ? 6 : 4
  const cut = fraction.slice(0, digits).replace(/0+$/, '')
  return cut ? `${whole}.${cut}` : whole
}

interface Resolved {
  endpoint?: Endpoint
  image?: string
  /** Why this side cannot be swapped right now. */
  reason?: string
}

/** A swap side from its key (an asset symbol or a launchpad token address), with the trade venue of a token. */
function useEndpoint(key: string, assets: Asset[], list: TokenInfo[]): Resolved {
  const isToken = key.startsWith('0x')
  const { data: fresh } = useTokenInfo(isToken ? (key as Address) : undefined)
  const info = isToken ? (fresh ?? list.find((item) => item.token.toLowerCase() === key.toLowerCase())) : undefined
  const { pool } = useDexPool(info)
  const { data: metadata } = useTokenMetadata(info)
  if (!isToken) {
    const asset = assets.find((item) => item.symbol === key) ?? ASSETS[0]
    return { endpoint: { kind: 'asset', asset } }
  }
  if (!info) return {}
  const stage = stageOf(info)
  let target: TradeTarget | undefined
  let reason: string | undefined
  if (stage === 'curve') target = { kind: 'curve' }
  else if (stage === 'pending') reason = `${info.symbol} filled its curve and is graduating. Open its page to finish graduation.`
  else if (info.version === 2 && pool?.hasLiquidity) target = { kind: 'dex', router: pool.router, wqms: pool.wqms }
  else if (info.version === 2) reason = `${info.symbol} graduated but its pool has no liquidity yet.`
  else reason = `${info.symbol} graduated on Launchpad V1, whose pool has no swap function yet (pending Router V2 upgrade).`
  return { endpoint: { kind: 'token', info, target }, image: metadata?.image, reason }
}

/** The swap page: one box to sell any QWAP asset or launchpad token and receive any other. */
export function QwapPage({ selected }: { selected: Address | undefined }) {
  const { address, isConnected } = useAccount()
  const client = usePublicClient({ chainId: QMS_CHAIN_ID })
  const assets = useAvailableAssets()
  const { data: tokenList } = useTokenList()
  const tokens = useMemo(() => tokenList?.tokens ?? [], [tokenList])
  const { data: balances } = useAssetBalances()
  const { data: holdings } = useMyHoldings()
  const { prices } = useUsdPrices()
  const images = useTokensMetadata(tokens)
  const runner = useSwapRunner()

  const [slippageBps, setSlippageBps] = useState(200)
  const [showSettings, setShowSettings] = useState(false)
  const [picker, setPicker] = useState<'from' | 'to'>()
  const [amountText, setAmountText] = useState('')
  const [, setResumeNonce] = useState(0)

  const [fromKey, setFromKey] = useState<string>(() => {
    const wanted = new URLSearchParams(window.location.search).get('asset')?.toUpperCase()
    return ASSETS.find((asset) => asset.symbol === wanted && asset.address)?.symbol ?? 'QMS'
  })
  const [toKey, setToKey] = useState<string>(() => (selected ? selected.toLowerCase() : fromKey === 'QMS' ? 'USDC' : 'QMS'))

  const from = useEndpoint(fromKey, assets, tokens)
  const to = useEndpoint(toKey, assets, tokens)
  const legs = from.endpoint && to.endpoint ? planLegs(from.endpoint, to.endpoint) : undefined

  const decimalsIn = from.endpoint ? endpointDecimals(from.endpoint) : 18
  const value = useMemo(() => {
    if (!amountText || amountText === '.') return undefined
    try {
      const parsed = parseUnits(amountText, decimalsIn)
      return parsed > 0n ? parsed : undefined
    } catch {
      return undefined
    }
  }, [amountText, decimalsIn])

  const holdingByToken = useMemo(() => new Map((holdings ?? []).map((holding) => [holding.info.token.toLowerCase(), holding.balance])), [holdings])
  const balanceOf = (resolved: Resolved): bigint => {
    const endpoint = resolved.endpoint
    if (!endpoint) return 0n
    if (endpoint.kind === 'asset') return balances?.[endpoint.asset.symbol] ?? 0n
    return holdingByToken.get(endpoint.info.token.toLowerCase()) ?? 0n
  }
  const fromBalance = balanceOf(from)
  const toBalance = balanceOf(to)
  const qmsBalance = balances?.QMS ?? 0n

  /** Most that can be sold: native QMS keeps a gas reserve and a curve cannot buy back more than it sold. */
  const sellCap = useMemo(() => {
    const endpoint = from.endpoint
    if (!endpoint) return 0n
    if (isQmsEndpoint(endpoint)) return fromBalance > GAS_RESERVE_WEI ? fromBalance - GAS_RESERVE_WEI : 0n
    if (endpoint.kind === 'token' && endpoint.target?.kind === 'curve') {
      const sellable = CURVE_SUPPLY - endpoint.info.curveTokensRemaining
      return fromBalance < sellable ? fromBalance : sellable
    }
    return fromBalance
  }, [from.endpoint, fromBalance])

  const usdPerUnit = (resolved: Resolved): number | undefined => {
    const endpoint = resolved.endpoint
    if (!endpoint || !prices) return undefined
    if (endpoint.kind === 'asset') return prices.asset[endpoint.asset.symbol]
    const { info } = endpoint
    if (!prices.qms || info.virtualTokens === 0n) return undefined
    return (Number(info.virtualQms) / Number(info.virtualTokens)) * prices.qms
  }
  const usdText = (resolved: Resolved, amount: bigint | undefined): string => {
    const perUnit = usdPerUnit(resolved)
    if (amount === undefined || amount === 0n) return perUnit === undefined ? 'N/A' : '$0.00'
    if (perUnit === undefined || !resolved.endpoint) return 'N/A'
    const dollars = Number(formatUnits(amount, endpointDecimals(resolved.endpoint))) * perUnit
    return dollars < 0.01 ? '<$0.01' : `$${dollars.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  }

  const plan = useQuery({
    queryKey: ['swap-plan', fromKey, toKey, value?.toString(), slippageBps, address, legs?.map((leg) => leg.type).join()],
    enabled: Boolean(client && legs && value && runner.status === 'idle'),
    refetchInterval: 8_000,
    queryFn: async (): Promise<{ quote: PlanQuote | undefined; gasPrice: bigint }> => {
      if (!client || !legs || !value) return { quote: undefined, gasPrice: 0n }
      const [quote, gasPrice] = await Promise.all([quotePlan({ client, account: address ?? ZERO, slippageBps }, legs, value), client.getGasPrice().catch(() => 0n)])
      return { quote, gasPrice }
    },
  })
  const quote = plan.data?.quote

  const resume = runner.status === 'idle' ? loadResume(address) : undefined
  const resumeFrom = useEndpoint(resume?.fromKey ?? 'QMS', assets, tokens)
  const resumeTo = useEndpoint(resume?.toKey ?? 'USDC', assets, tokens)
  const resumeLegs = resume && resumeFrom.endpoint && resumeTo.endpoint ? planLegs(resumeFrom.endpoint, resumeTo.endpoint) : undefined

  // Review step: the next leg is priced again with the QMS the first leg left in the wallet.
  const nextLeg = runner.activeLegs?.[runner.legIndex]
  const nextAmount = spendable(runner.carry, qmsBalance)
  const review = useQuery({
    queryKey: ['swap-review', runner.legIndex, nextAmount.toString(), slippageBps, nextLeg?.type],
    enabled: Boolean(client && nextLeg && runner.status === 'review' && nextAmount > 0n),
    refetchInterval: 8_000,
    queryFn: async () => (client && nextLeg ? quoteLeg({ client, account: address ?? ZERO, slippageBps }, nextLeg, nextAmount) : undefined),
  })

  const choose = (side: 'from' | 'to', pick: Pick) => {
    const key = pick.kind === 'asset' ? pick.asset.symbol : pick.info.token.toLowerCase()
    // Picking the token that is already on the other side swaps the two sides.
    if (side === 'from') {
      if (key === toKey) setToKey(fromKey)
      setFromKey(key)
    } else {
      if (key === fromKey) setFromKey(toKey)
      setToKey(key)
    }
    setAmountText('')
    runner.reset()
    setPicker(undefined)
  }
  const flip = () => {
    setFromKey(toKey)
    setToKey(fromKey)
    setAmountText('')
    runner.reset()
  }
  const onChip = (percent: number | 'max') => {
    const amount = percent === 'max' ? sellCap : (sellCap * BigInt(percent)) / 100n
    setAmountText(amount === 0n ? '' : formatUnits(amount, decimalsIn))
  }

  const insufficient = value !== undefined && value > sellCap
  const unavailable = from.reason ?? to.reason
  const sameSide = fromKey === toKey
  const start = () => {
    if (!legs || !value || !address || !quote) return
    void runner.start({ legs, fromKey, toKey, slippageBps }, value, address)
  }
  const doResume = () => {
    if (!resume || !resumeLegs) return
    setFromKey(resume.fromKey)
    setToKey(resume.toKey)
    setSlippageBps(resume.slippageBps)
    setAmountText('')
    runner.resume(resume, resumeLegs)
  }

  const routeText = quote?.steps
    .map((step) => (step.route ? step.route.symbols.join(' › ') : step.leg.type === 'token-buy' ? `QMS › ${step.leg.info.symbol}` : `${step.leg.type === 'token-sell' ? step.leg.info.symbol : ''} › QMS`))
    .join('  +  ')
  const impact = quote?.steps.reduce((sum, step) => sum + (step.route?.priceImpactPct ?? 0), 0)
  const hasExt = quote?.steps.some((step) => step.route)
  const networkFee = quote && plan.data ? (quote.steps.reduce((sum, step) => sum + legGas(step.leg, step.route?.hops), 0n) * plan.data.gasPrice * 12n) / 10n : undefined
  const toAmount = runner.status === 'done' && runner.finalOut !== undefined ? runner.finalOut : quote?.out
  const toDecimals = to.endpoint ? endpointDecimals(to.endpoint) : 18

  const balanceMaps = useMemo(() => {
    const map = new Map<string, bigint>()
    for (const [symbol, amount] of Object.entries(balances ?? {})) map.set(symbol, amount)
    for (const holding of holdings ?? []) map.set(holding.info.token.toLowerCase(), holding.balance)
    return map
  }, [balances, holdings])
  const usdMap = useMemo(() => {
    const map = new Map<string, number | undefined>()
    for (const asset of assets) map.set(asset.symbol, prices?.asset[asset.symbol])
    for (const info of tokens) map.set(info.token.toLowerCase(), prices?.qms && info.virtualTokens > 0n ? (Number(info.virtualQms) / Number(info.virtualTokens)) * prices.qms : undefined)
    return map
  }, [assets, prices, tokens])

  const busy = runner.status === 'running'
  function buttonState(): { label: string; disabled: boolean } {
    if (!isConnected) return { label: 'Connect wallet', disabled: false }
    if (sameSide || !from.endpoint || !to.endpoint) return { label: 'Choose two different tokens', disabled: true }
    if (unavailable) return { label: 'Swap not available', disabled: true }
    if (!value) return { label: 'Enter an amount', disabled: true }
    if (insufficient) {
      const gasOnly = isQmsEndpoint(from.endpoint) && value <= fromBalance
      return { label: gasOnly ? 'Keep 0.05 QMS for gas' : `Insufficient ${endpointSymbol(from.endpoint)} balance`, disabled: true }
    }
    if (plan.isLoading || plan.isFetching) return { label: 'Fetching the best price...', disabled: true }
    if (!quote) return { label: 'No route with enough liquidity', disabled: true }
    return { label: legs && legs.length > 1 ? `Start swap (${legs.length} steps)` : 'Swap', disabled: false }
  }
  const state = buttonState()

  return (
    <main className="relative isolate mx-auto max-w-xl px-4 pb-24 pt-10">
      <QuantumBackground />
      <div className="mb-6">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold" style={{ background: 'var(--accent-soft)', color: 'var(--accent-hover)' }}>
          <ArrowRightLeft className="size-3.5" /> QWAP
        </div>
        <h1 className="display text-4xl font-bold sm:text-5xl">Swap</h1>
        <p className="mt-2 text-pretty" style={{ color: 'var(--muted)' }}>
          Trade one token for another. Launchpad tokens, QMS, USDC, USDT, WETH and WBTC all work from the same box.{' '}
          <Link to="/docs/multi-asset-trading" className="underline underline-offset-2" style={{ color: 'var(--accent-hover)' }}>How it works</Link>
        </p>
      </div>

      <div className="glass-card rounded-[2rem] p-3 sm:p-4">
        <div className="mb-2 flex items-center justify-end">
          <button type="button" onClick={() => setShowSettings((open) => !open)} aria-expanded={showSettings} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold" style={{ color: 'var(--muted)' }}>
            <SlidersHorizontal className="size-4" aria-hidden="true" /> Slippage {(slippageBps / 100).toFixed(2)}%
          </button>
        </div>
        {showSettings && (
          <div className="mb-3 rounded-2xl p-4 glass-inner">
            <SlippageControl bps={slippageBps} onChange={setSlippageBps} />
          </div>
        )}

        {resume && runner.status === 'idle' && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-sm" style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent)' }} role="status">
            <span>
              Unfinished swap: the first step left{' '}
              <strong className="tabular-nums">{trimAmount(BigInt(resume.carry), 18)} QMS</strong> in your wallet. Your balances are shown above.
            </span>
            <span className="flex gap-2">
              <button type="button" onClick={doResume} disabled={!resumeLegs} className="min-h-9 rounded-full px-4 text-xs font-bold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
                Resume swap
              </button>
              <button
                type="button"
                onClick={() => {
                  if (address) clearResume(address)
                  setResumeNonce((n) => n + 1)
                }}
                className="min-h-9 rounded-full px-3 text-xs font-semibold"
                style={{ color: 'var(--muted)' }}
              >
                Dismiss
              </button>
            </span>
          </div>
        )}

        {from.endpoint && (
          <SwapBox
            label="Sell"
            endpoint={from.endpoint}
            image={from.image}
            balanceText={trimAmount(fromBalance, decimalsIn)}
            amount={amountText}
            onAmount={runner.status === 'idle' ? setAmountText : undefined}
            usdText={usdText(from, value)}
            onChip={runner.status === 'idle' ? onChip : undefined}
            onSelect={() => setPicker('from')}
          />
        )}

        <div className="relative z-10 -my-3 flex justify-center">
          <button
            type="button"
            onClick={flip}
            disabled={busy}
            aria-label="Switch the two tokens"
            className="grid size-11 place-items-center rounded-full"
            style={{ background: 'var(--panel)', border: '1px solid var(--border)', color: 'var(--ink)' }}
          >
            <ArrowDownUp className="size-5" aria-hidden="true" />
          </button>
        </div>

        {to.endpoint && (
          <SwapBox
            label="Receive"
            endpoint={to.endpoint}
            image={to.image}
            balanceText={trimAmount(toBalance, toDecimals)}
            amount={toAmount !== undefined ? trimAmount(toAmount, toDecimals) : ''}
            usdText={usdText(to, toAmount)}
            onSelect={() => setPicker('to')}
          />
        )}

        {unavailable && (
          <p className="mt-3 rounded-2xl p-3 text-sm" style={{ background: 'rgb(var(--tint) / 0.06)', color: 'var(--muted)' }} role="status">
            {unavailable} {to.endpoint?.kind === 'token' && <Link to={`/token/${to.endpoint.info.token}`} className="underline underline-offset-2">Open token page</Link>}
          </p>
        )}

        {quote && runner.status === 'idle' && (
          <div className="mt-3 rounded-2xl p-4 glass-inner">
            <Row label="Route" value={routeText ?? ''} />
            <Row label="Estimated output" value={`${trimAmount(quote.out, toDecimals)} ${to.endpoint ? endpointSymbol(to.endpoint) : ''}`} />
            <Row label={`Minimum received (${(slippageBps / 100).toFixed(2)}% slippage)`} value={`${trimAmount(quote.min, toDecimals)} ${to.endpoint ? endpointSymbol(to.endpoint) : ''}`} />
            <Row label="Price impact" value={hasExt ? `${(impact ?? 0).toFixed(2)}%` : 'Set by the curve or pool'} />
            <Row label="Trading fees" value={quote.steps.map((step) => step.fee).join(' + ')} />
            <Row label="Network fee (estimate)" value={networkFee === undefined || networkFee === 0n ? 'N/A' : `${trimAmount(networkFee, 18)} QMS`} />
            {legs && legs.length > 1 && <Row label="Steps" value={`${legs.length} transactions you sign one by one`} />}
          </div>
        )}

        {runner.steps.length > 0 && runner.status !== 'idle' && (
          <div className="mt-3">
            <TxStepper steps={runner.steps} />
          </div>
        )}

        {runner.status === 'review' && nextLeg && (
          <div className="mt-3 rounded-2xl p-4 glass-inner">
            <p className="text-sm font-semibold">Review the next step</p>
            <p className="mt-1 text-xs text-pretty" style={{ color: 'var(--muted)' }}>
              The first step is done and the real amount received is {trimAmount(runner.carry, 18)} QMS. The next step uses at most {trimAmount(nextAmount, 18)} QMS and keeps a small QMS reserve for gas. Prices are quoted again below.
            </p>
            <Row label="You send" value={`${trimAmount(nextAmount, 18)} QMS`} />
            <Row label="You receive (estimate)" value={review.data ? `${trimAmount(review.data.out, toDecimals)} ${to.endpoint ? endpointSymbol(to.endpoint) : ''}` : review.isLoading ? '...' : 'No route'} />
            <Row label="Minimum received" value={review.data ? `${trimAmount(review.data.min, toDecimals)}` : '...'} />
          </div>
        )}

        {runner.error && (
          <p className="mt-3 rounded-2xl p-3 text-sm" role="alert" style={{ background: 'rgb(var(--tint) / 0.06)', border: '1px solid var(--danger)', color: 'var(--danger)' }}>
            {runner.error}
          </p>
        )}

        {runner.status === 'done' && (
          <p className="mt-3 rounded-2xl p-3 text-sm" role="status" style={{ background: 'var(--accent-soft)' }}>
            Swap complete. You received {runner.finalOut !== undefined ? trimAmount(runner.finalOut, toDecimals) : ''} {to.endpoint ? endpointSymbol(to.endpoint) : ''}.
          </p>
        )}

        <div className="mt-3">
          {!isConnected ? (
            <ConnectKitButton.Custom>
              {({ show }) => (
                <button onClick={show} className="min-h-14 w-full rounded-2xl text-base font-bold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
                  Connect wallet
                </button>
              )}
            </ConnectKitButton.Custom>
          ) : runner.status === 'done' ? (
            <button
              onClick={() => {
                runner.reset()
                setAmountText('')
              }}
              className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl text-base font-bold"
              style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
            >
              <RotateCcw className="size-4" aria-hidden="true" /> New swap
            </button>
          ) : runner.status === 'review' ? (
            <button
              onClick={() => address && void runner.next(nextAmount, address)}
              disabled={!review.data || nextAmount === 0n}
              className="min-h-14 w-full rounded-2xl text-base font-bold disabled:cursor-not-allowed disabled:opacity-50"
              style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
            >
              {nextLeg ? `Confirm step ${runner.legIndex + 1}: ${nextLeg.type === 'token-buy' ? `buy ${nextLeg.info.symbol}` : nextLeg.type === 'qms-to-asset' ? `swap QMS to ${nextLeg.asset.symbol}` : 'continue'}` : 'Continue'}
            </button>
          ) : (
            <button
              onClick={start}
              disabled={state.disabled || busy}
              className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl text-base font-bold disabled:cursor-not-allowed disabled:opacity-50"
              style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
            >
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {busy ? 'Confirm in your wallet...' : state.label}
            </button>
          )}
        </div>
        {runner.status === 'review' && (
          <p className="mt-2 text-center text-xs" style={{ color: 'var(--subtle)' }}>
            You can leave this page. The unfinished swap is saved and can be resumed from here.
          </p>
        )}
      </div>

      <TokenSelectModal
        open={picker !== undefined}
        onClose={() => setPicker(undefined)}
        onPick={(pick) => picker && choose(picker, pick)}
        tokens={tokens}
        assets={assets}
        images={new Map([...images].map(([key, meta]) => [key, meta.image]))}
        balances={balanceMaps}
        usd={usdMap}
        currentKey={picker === 'from' ? fromKey : picker === 'to' ? toKey : ''}
      />
      <p className="mt-4 text-center text-xs text-pretty" style={{ color: 'var(--subtle)' }}>
        Launchpad tokens trade on their bonding curve or their pool, and QMS, USDC, USDT, WETH and WBTC on QWAP. Every step is signed in your own wallet.
      </p>
    </main>
  )
}
