import type { Address, Hex, PublicClient, TransactionReceipt } from 'viem'
import type { TokenInfo } from '@/hooks/useTokens'
import {
  buyLegOne,
  buyLegTwo,
  bestRoute,
  ensureAllowance,
  receivedFromLogs,
  sellLegOne,
  sellLegTwo,
  type FlowContext,
  type StepId,
  type StepStatus,
} from './multiAssetFlow'
import { quoteBuyLeg, quoteSellLeg, type TradeTarget } from './multiAsset'
import { EXT_QWAP_ROUTER, POOL_FEE_BPS, getAsset, type Asset } from './qwap'
import {
  deadlineIn,
  loadPools,
  minAfterSlippage,
  quoteRoutes,
  swapTokensRequest,
  type RouteQuote,
  type TxLike,
} from './qwapRouting'

/**
 * Pure planning for the Swap page: any "sell X, receive Y" between native QMS, the QWAP assets and the launchpad
 * tokens is turned into one or two legs, always through native QMS when two legs are needed. Each leg is one
 * ordinary transaction signed by the user's wallet; nothing here sends anything by itself.
 */

export type Endpoint = { kind: 'asset'; asset: Asset } | { kind: 'token'; info: TokenInfo; target: TradeTarget | undefined }

export const QMS = getAsset('QMS')
export const isQmsEndpoint = (endpoint: Endpoint): boolean => endpoint.kind === 'asset' && !endpoint.asset.address
export const endpointKey = (endpoint: Endpoint): string => (endpoint.kind === 'asset' ? endpoint.asset.symbol : endpoint.info.token.toLowerCase())
export const endpointSymbol = (endpoint: Endpoint): string => (endpoint.kind === 'asset' ? endpoint.asset.symbol : endpoint.info.symbol)
export const endpointDecimals = (endpoint: Endpoint): number => (endpoint.kind === 'asset' ? endpoint.asset.decimals : 18)

export type Leg =
  | { type: 'asset-to-qms'; asset: Asset }
  | { type: 'qms-to-asset'; asset: Asset }
  | { type: 'asset-to-asset'; from: Asset; to: Asset }
  | { type: 'token-sell'; info: TokenInfo; target: TradeTarget }
  | { type: 'token-buy'; info: TokenInfo; target: TradeTarget }

/** The legs that turn `from` into `to`, or undefined when that pair cannot be swapped here. */
export function planLegs(from: Endpoint, to: Endpoint): Leg[] | undefined {
  if (endpointKey(from) === endpointKey(to)) return undefined
  if (from.kind === 'token' && !from.target) return undefined
  if (to.kind === 'token' && !to.target) return undefined

  if (from.kind === 'asset' && to.kind === 'asset') {
    if (isQmsEndpoint(from)) return [{ type: 'qms-to-asset', asset: to.asset }]
    if (isQmsEndpoint(to)) return [{ type: 'asset-to-qms', asset: from.asset }]
    return [{ type: 'asset-to-asset', from: from.asset, to: to.asset }]
  }
  if (from.kind === 'asset' && to.kind === 'token' && to.target) {
    const buy: Leg = { type: 'token-buy', info: to.info, target: to.target }
    return isQmsEndpoint(from) ? [buy] : [{ type: 'asset-to-qms', asset: from.asset }, buy]
  }
  if (from.kind === 'token' && from.target && to.kind === 'asset') {
    const sell: Leg = { type: 'token-sell', info: from.info, target: from.target }
    return isQmsEndpoint(to) ? [sell] : [sell, { type: 'qms-to-asset', asset: to.asset }]
  }
  if (from.kind === 'token' && from.target && to.kind === 'token' && to.target) {
    return [
      { type: 'token-sell', info: from.info, target: from.target },
      { type: 'token-buy', info: to.info, target: to.target },
    ]
  }
  return undefined
}

export interface LegQuoteResult {
  out: bigint
  min: bigint
  route?: RouteQuote
  fee: string
}

export interface QuoteContext {
  client: PublicClient
  account: Address
  slippageBps: number
}

const poolFee = (hops: number) => `${(Number(POOL_FEE_BPS) * hops) / 100}% (${hops} QWAP pool${hops === 1 ? '' : 's'})`

/** One leg priced at `amountIn`, or undefined when there is nothing to swap through. */
export async function quoteLeg(ctx: QuoteContext, leg: Leg, amountIn: bigint): Promise<LegQuoteResult | undefined> {
  if (amountIn <= 0n) return undefined
  if (leg.type === 'token-buy') {
    const quote = await quoteBuyLeg(ctx.client, leg.info, leg.target, amountIn, ctx.slippageBps, ctx.account)
    return quote && { out: quote.amountOut, min: quote.minOut, fee: quote.fee }
  }
  if (leg.type === 'token-sell') {
    const quote = await quoteSellLeg(ctx.client, leg.info, leg.target, amountIn, ctx.slippageBps, ctx.account)
    return quote && { out: quote.amountOut, min: quote.minOut, fee: quote.fee }
  }
  const [from, to] = leg.type === 'asset-to-qms' ? [leg.asset, QMS] : leg.type === 'qms-to-asset' ? [QMS, leg.asset] : [leg.from, leg.to]
  const pools = await loadPools(ctx.client)
  const [best] = await quoteRoutes(ctx.client, from, to, amountIn, pools)
  if (!best) return undefined
  return { out: best.out, min: minAfterSlippage(best.out, ctx.slippageBps), route: best, fee: poolFee(best.hops) }
}

export interface PlanStepQuote extends LegQuoteResult {
  leg: Leg
  amountIn: bigint
}

export interface PlanQuote {
  steps: PlanStepQuote[]
  out: bigint
  /** Worst case after slippage on every leg. */
  min: bigint
}

/** Prices every leg in order. The minimum is chained through each leg's own slippage. */
export async function quotePlan(ctx: QuoteContext, legs: Leg[], amountIn: bigint): Promise<PlanQuote | undefined> {
  const steps: PlanStepQuote[] = []
  let expected = amountIn
  let worst = amountIn
  for (const leg of legs) {
    const exp = await quoteLeg(ctx, leg, expected)
    if (!exp) return undefined
    const low = worst === expected ? exp : await quoteLeg(ctx, leg, worst)
    if (!low) return undefined
    steps.push({ ...exp, leg, amountIn: expected })
    expected = exp.out
    worst = low.min
  }
  return { steps, out: expected, min: worst }
}

export interface ExecContext {
  client: PublicClient
  account: Address
  send: FlowContext['send']
  slippageBps: number
  onStep: (step: StepId, status: StepStatus, detail?: { hash?: Hex; note?: string }) => void
}

/** Never read: legs without a launchpad token still need a FlowContext of the shared helpers. */
const NO_TOKEN = undefined as unknown as TokenInfo

/** Swaps one QWAP asset for another through the best route: approve exactly `amountIn`, then swap. */
async function assetToAsset(ctx: ExecContext, from: Asset, to: Asset, amountIn: bigint): Promise<{ out: bigint; receipt: TransactionReceipt }> {
  const flow: FlowContext = { ...ctx, info: NO_TOKEN, target: { kind: 'curve' }, asset: from }
  await bestRoute(flow, from, to, amountIn)
  if (from.address) await ensureAllowance(flow, from.address, EXT_QWAP_ROUTER, amountIn)
  const route = await bestRoute(flow, from, to, amountIn) // priced again right before signing
  const request: TxLike = swapTokensRequest(route, ctx.account, minAfterSlippage(route.out, ctx.slippageBps), deadlineIn(1200))
  ctx.onStep('swap', 'active')
  const receipt = await ctx.send(request, { onHash: (hash) => ctx.onStep('swap', 'active', { hash }) })
  ctx.onStep('swap', 'done', { hash: receipt.transactionHash })
  return { out: to.address ? receivedFromLogs(receipt, to.address, ctx.account) : 0n, receipt }
}

/** Runs one leg with the user's wallet. `out` is the amount received in the leg's output unit. */
export async function executeLeg(ctx: ExecContext, leg: Leg, amountIn: bigint): Promise<{ out: bigint; receipt?: TransactionReceipt }> {
  const base = { ...ctx, info: NO_TOKEN, target: { kind: 'curve' } as TradeTarget, asset: QMS }
  switch (leg.type) {
    case 'asset-to-qms': {
      const { received } = await buyLegOne({ ...base, asset: leg.asset }, amountIn)
      return { out: received }
    }
    case 'qms-to-asset': {
      const { received, receipt } = await sellLegTwo({ ...base, asset: leg.asset }, amountIn)
      return { out: received, receipt }
    }
    case 'asset-to-asset':
      return assetToAsset(ctx, leg.from, leg.to, amountIn)
    case 'token-sell': {
      const { received } = await sellLegOne({ ...base, info: leg.info, target: leg.target }, amountIn)
      return { out: received }
    }
    case 'token-buy': {
      const { tokens, receipt } = await buyLegTwo({ ...base, info: leg.info, target: leg.target }, amountIn)
      return { out: tokens, receipt }
    }
  }
}

/** Short labels for the steps one leg goes through, in order. */
export function legSteps(leg: Leg): Array<{ id: StepId; label: string }> {
  switch (leg.type) {
    case 'asset-to-qms':
      return [
        { id: 'approve', label: `Approve ${leg.asset.symbol}` },
        { id: 'swap', label: `Swap ${leg.asset.symbol} to QMS` },
      ]
    case 'qms-to-asset':
      return [{ id: 'swap', label: `Swap QMS to ${leg.asset.symbol}` }]
    case 'asset-to-asset':
      return [
        { id: 'approve', label: `Approve ${leg.from.symbol}` },
        { id: 'swap', label: `Swap ${leg.from.symbol} to ${leg.to.symbol}` },
      ]
    case 'token-sell':
      return [
        { id: 'approve', label: `Approve ${leg.info.symbol}` },
        { id: 'trade', label: `Sell ${leg.info.symbol}` },
      ]
    case 'token-buy':
      return [{ id: 'trade', label: `Buy ${leg.info.symbol}` }]
  }
}

/** Gas units a leg is expected to use, for the network fee estimate only. */
export function legGas(leg: Leg, hops = 1): bigint {
  switch (leg.type) {
    case 'asset-to-qms':
    case 'asset-to-asset':
      return 50_000n + 90_000n + 80_000n * BigInt(hops)
    case 'qms-to-asset':
      return 90_000n + 80_000n * BigInt(hops)
    case 'token-sell':
      return 50_000n + 220_000n
    case 'token-buy':
      return 240_000n
  }
}
