import { erc20Abi, parseEventLogs, type Address, type Hex, type PublicClient, type TransactionReceipt } from 'viem'
import type { TokenInfo } from '@/hooks/useTokens'
import {
  GAS_RESERVE_WEI,
  qmsFromCurveSell,
  qmsFromWithdrawal,
  qmsReceivedByBalance,
  quoteBuyLeg,
  quoteSellLeg,
  type LegQuote,
  type TradeTarget,
} from './multiAsset'
import { EXT_QWAP_ROUTER, EXT_WQMS, getAsset, type Asset } from './qwap'
import {
  approveRequest,
  deadlineIn,
  loadPools,
  minAfterSlippage,
  quoteRoutes,
  swapFromQmsRequest,
  swapToQmsRequest,
  type RouteQuote,
  type TxLike,
} from './qwapRouting'

export type StepId = 'approve' | 'swap' | 'trade' | 'confirmed' | 'finalized'
export type StepStatus = 'idle' | 'active' | 'done' | 'error'

export interface FlowContext {
  client: PublicClient
  account: Address
  /** Signs and sends one transaction with the user's wallet and resolves with its receipt. */
  send: (request: TxLike, options?: { onHash?: (hash: Hex) => void }) => Promise<TransactionReceipt>
  info: TokenInfo
  target: TradeTarget
  asset: Asset
  slippageBps: number
  onStep: (step: StepId, status: StepStatus, detail?: { hash?: Hex; note?: string }) => void
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const QMS = getAsset('QMS')

/** Best route between the asset and native QMS, or an error that says why there is none. */
export async function bestRoute(ctx: FlowContext, from: Asset, to: Asset, amountIn: bigint): Promise<RouteQuote> {
  const pools = await loadPools(ctx.client)
  const [best] = await quoteRoutes(ctx.client, from, to, amountIn, pools)
  if (!best) throw new Error(`No QWAP route with enough liquidity between ${from.symbol} and ${to.symbol}.`)
  return best
}

/** Approves exactly `amount` when the current allowance is smaller. Resolves false when nothing was needed. */
export async function ensureAllowance(ctx: FlowContext, token: Address, spender: Address, amount: bigint): Promise<boolean> {
  const allowance = await ctx.client.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [ctx.account, spender] })
  if (allowance >= amount) return false
  ctx.onStep('approve', 'active')
  const receipt = await ctx.send(approveRequest(token, spender, amount), { onHash: (hash) => ctx.onStep('approve', 'active', { hash }) })
  ctx.onStep('approve', 'done', { hash: receipt.transactionHash })
  return true
}

/** Tokens of `token` that arrived at `account` in this transaction, from the ERC-20 Transfer logs. */
export function receivedFromLogs(receipt: TransactionReceipt, token: Address, account: Address): bigint {
  return parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs })
    .filter((log) => same(log.address, token) && same(log.args.to, account))
    .reduce((sum, log) => sum + log.args.value, 0n)
}

/** BUY leg 1: approve the asset (exact amount) and swap it to native QMS on the external QWAP. Returns the QMS received. */
export async function buyLegOne(ctx: FlowContext, amountIn: bigint): Promise<{ received: bigint; hash: Hex }> {
  const asset = ctx.asset
  if (!asset.address) throw new Error('Native QMS needs no swap.')
  await bestRoute(ctx, asset, QMS, amountIn) // fail early if there is nothing to swap through
  await ensureAllowance(ctx, asset.address, EXT_QWAP_ROUTER, amountIn)
  // The approval can take a while: price the swap again just before it is signed.
  const route = await bestRoute(ctx, asset, QMS, amountIn)
  const request = swapToQmsRequest(route, ctx.account, minAfterSlippage(route.out, ctx.slippageBps), deadlineIn(1200))
  ctx.onStep('swap', 'active')
  const receipt = await ctx.send(request, { onHash: (hash) => ctx.onStep('swap', 'active', { hash }) })
  const received = qmsFromWithdrawal(receipt, EXT_WQMS, EXT_QWAP_ROUTER) ?? (await qmsReceivedByBalance(ctx.client, receipt, ctx.account))
  ctx.onStep('swap', 'done', { hash: receipt.transactionHash, note: `${received}` })
  return { received, hash: receipt.transactionHash }
}

/** Fresh quote for the launchpad-token side of a buy (curve or internal DEX). */
export const quoteBuyTrade = (ctx: Pick<FlowContext, 'client' | 'info' | 'target' | 'slippageBps' | 'account'>, qmsIn: bigint): Promise<LegQuote | undefined> =>
  quoteBuyLeg(ctx.client, ctx.info, ctx.target, qmsIn, ctx.slippageBps, ctx.account)

/** BUY leg 2: native QMS -> launchpad token. The user confirms this transaction separately. */
export async function buyLegTwo(ctx: FlowContext, spend: bigint): Promise<{ tokens: bigint; hash: Hex; receipt: TransactionReceipt }> {
  const quote = await quoteBuyTrade(ctx, spend)
  if (!quote) throw new Error('This amount cannot be bought right now.')
  ctx.onStep('trade', 'active')
  const receipt = await ctx.send(quote.request, { onHash: (hash) => ctx.onStep('trade', 'active', { hash }) })
  ctx.onStep('trade', 'done', { hash: receipt.transactionHash })
  return { tokens: receivedFromLogs(receipt, ctx.info.token, ctx.account), hash: receipt.transactionHash, receipt }
}

/** SELL leg 1: approve the launchpad token (exact amount) and sell it for native QMS. Returns the QMS received. */
export async function sellLegOne(ctx: FlowContext, tokenAmount: bigint): Promise<{ received: bigint; hash: Hex }> {
  const first = await quoteSellLeg(ctx.client, ctx.info, ctx.target, tokenAmount, ctx.slippageBps, ctx.account)
  if (!first?.spender) throw new Error('This amount cannot be sold right now.')
  await ensureAllowance(ctx, ctx.info.token, first.spender, tokenAmount)
  const quote = await quoteSellLeg(ctx.client, ctx.info, ctx.target, tokenAmount, ctx.slippageBps, ctx.account)
  if (!quote) throw new Error('This amount cannot be sold right now.')
  ctx.onStep('trade', 'active')
  const receipt = await ctx.send(quote.request, { onHash: (hash) => ctx.onStep('trade', 'active', { hash }) })
  const received =
    (ctx.target.kind === 'curve'
      ? qmsFromCurveSell(receipt, ctx.info, ctx.account)
      : qmsFromWithdrawal(receipt, ctx.target.wqms, ctx.target.router)) ?? (await qmsReceivedByBalance(ctx.client, receipt, ctx.account))
  ctx.onStep('trade', 'done', { hash: receipt.transactionHash, note: `${received}` })
  return { received, hash: receipt.transactionHash }
}

/** Fresh route for the asset side of a sell: native QMS -> asset. */
export async function quoteSellSwap(ctx: Pick<FlowContext, 'client' | 'asset' | 'slippageBps'>, qmsIn: bigint): Promise<RouteQuote | undefined> {
  const pools = await loadPools(ctx.client)
  const [best] = await quoteRoutes(ctx.client, QMS, ctx.asset, qmsIn, pools)
  return best
}

/** SELL leg 2: native QMS -> asset on the external QWAP. The user confirms this transaction separately. */
export async function sellLegTwo(ctx: FlowContext, spend: bigint): Promise<{ received: bigint; hash: Hex; receipt: TransactionReceipt }> {
  const route = await quoteSellSwap(ctx, spend)
  if (!route) throw new Error(`No QWAP route with enough liquidity from QMS to ${ctx.asset.symbol}.`)
  const request = swapFromQmsRequest(route, ctx.account, minAfterSlippage(route.out, ctx.slippageBps), deadlineIn(1200))
  ctx.onStep('swap', 'active')
  const receipt = await ctx.send(request, { onHash: (hash) => ctx.onStep('swap', 'active', { hash }) })
  ctx.onStep('swap', 'done', { hash: receipt.transactionHash })
  const asset = ctx.asset.address
  return { received: asset ? receivedFromLogs(receipt, asset, ctx.account) : 0n, hash: receipt.transactionHash, receipt }
}

/** Resolves true once the chain's finalized block has reached `blockNumber` (false if it did not within the timeout). */
export async function waitFinalized(client: Pick<PublicClient, 'getBlock'>, blockNumber: bigint, timeoutMs = 90_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const block = await client.getBlock({ blockTag: 'finalized' }).catch(() => undefined)
    if (block && block.number >= blockNumber) return true
    await new Promise((resolve) => setTimeout(resolve, 2_000))
  }
  return false
}

export { GAS_RESERVE_WEI }
