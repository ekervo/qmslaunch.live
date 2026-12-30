import { encodeFunctionData, parseAbi, parseEventLogs, type Address, type TransactionReceipt } from 'viem'
import type { TokenInfo } from '@/hooks/useTokens'
import { launchpadAbi } from './launchpadAbi'
import { routerV2Abi } from './dexV2Abi'
import { deadlineIn, minAfterSlippage, type Reader, type TxLike } from './qwapRouting'
import type { AssetSymbol } from './qwap'

/**
 * Pure helpers for Multi-Asset trading. A trade with an asset other than QMS is two separate transactions made by
 * the user's own wallet: swap on the external QWAP DEX (asset <-> native QMS) and then the existing launchpad or
 * internal DEX leg (native QMS <-> launchpad token). Nothing here sends a transaction or touches a contract.
 */

/** Where the launchpad-token leg of a trade happens. */
export type TradeTarget = { kind: 'curve' } | { kind: 'dex'; router: Address; wqms: Address }

export interface LegQuote {
  /** Tokens received (buy) or native QMS received (sell). */
  amountOut: bigint
  minOut: bigint
  request: TxLike
  /** Contract that must be approved for the token before a sell. */
  spender?: Address
  /** Human readable fee line. */
  fee: string
  /** Part of the input a capped curve buy gives back. */
  refund: bigint
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Quote and transaction for "native QMS -> launchpad token". */
export async function quoteBuyLeg(
  client: Reader,
  info: TokenInfo,
  target: TradeTarget,
  qmsIn: bigint,
  slippageBps: number,
  account: Address,
): Promise<LegQuote | undefined> {
  if (qmsIn <= 0n) return undefined
  if (target.kind === 'curve') {
    const [tokensOut, feeQms, , refund, feeBps] = await client.readContract({
      address: info.launchpad,
      abi: launchpadAbi,
      functionName: 'quoteBuy',
      args: [info.token, qmsIn],
    })
    if (tokensOut === 0n) return undefined
    const minOut = minAfterSlippage(tokensOut, slippageBps)
    return {
      amountOut: tokensOut,
      minOut,
      refund,
      fee: `${(Number(feeBps) / 100).toFixed(2)}% (${Number(feeQms) / 1e18} QMS)`,
      request: {
        to: info.launchpad,
        value: qmsIn,
        data: encodeFunctionData({ abi: launchpadAbi, functionName: 'buy', args: [info.token, minOut] }),
      },
    }
  }
  const path = [target.wqms, info.token] as const
  const amounts = await client.readContract({ address: target.router, abi: routerV2Abi, functionName: 'getAmountsOut', args: [qmsIn, [...path]] })
  const tokensOut = amounts[1] ?? 0n
  if (tokensOut === 0n) return undefined
  const minOut = minAfterSlippage(tokensOut, slippageBps)
  return {
    amountOut: tokensOut,
    minOut,
    refund: 0n,
    fee: '0.30% pool fee',
    request: {
      to: target.router,
      value: qmsIn,
      data: encodeFunctionData({ abi: routerV2Abi, functionName: 'swapExactETHForTokens', args: [minOut, [...path], account, deadlineIn(1200)] }),
    },
  }
}

/** Quote and transaction for "launchpad token -> native QMS". */
export async function quoteSellLeg(
  client: Reader,
  info: TokenInfo,
  target: TradeTarget,
  tokenAmount: bigint,
  slippageBps: number,
  account: Address,
): Promise<LegQuote | undefined> {
  if (tokenAmount <= 0n) return undefined
  if (target.kind === 'curve') {
    const [qmsOut, feeQms, feeBps] = await client.readContract({
      address: info.launchpad,
      abi: launchpadAbi,
      functionName: 'quoteSell',
      args: [info.token, tokenAmount],
    })
    if (qmsOut === 0n) return undefined
    const minOut = minAfterSlippage(qmsOut, slippageBps)
    return {
      amountOut: qmsOut,
      minOut,
      refund: 0n,
      spender: info.launchpad,
      fee: `${(Number(feeBps) / 100).toFixed(2)}% (${Number(feeQms) / 1e18} QMS)`,
      request: {
        to: info.launchpad,
        data: encodeFunctionData({ abi: launchpadAbi, functionName: 'sell', args: [info.token, tokenAmount, minOut] }),
      },
    }
  }
  const path = [info.token, target.wqms] as const
  const amounts = await client.readContract({ address: target.router, abi: routerV2Abi, functionName: 'getAmountsOut', args: [tokenAmount, [...path]] })
  const qmsOut = amounts[1] ?? 0n
  if (qmsOut === 0n) return undefined
  const minOut = minAfterSlippage(qmsOut, slippageBps)
  return {
    amountOut: qmsOut,
    minOut,
    refund: 0n,
    spender: target.router,
    fee: '0.30% pool fee',
    request: {
      to: target.router,
      data: encodeFunctionData({
        abi: routerV2Abi,
        functionName: 'swapExactTokensForETH',
        args: [tokenAmount, minOut, [...path], account, deadlineIn(1200)],
      }),
    },
  }
}

const wqmsEvents = parseAbi(['event Withdrawal(address indexed src, uint256 wad)'])

/** Native QMS a router paid out in the swap, read from the wrapped-QMS Withdrawal log (src = the router). */
export function qmsFromWithdrawal(receipt: TransactionReceipt, wqms: Address, router: Address): bigint | undefined {
  const logs = parseEventLogs({ abi: wqmsEvents, eventName: 'Withdrawal', logs: receipt.logs })
  const match = logs.find((log) => same(log.address, wqms) && same(log.args.src, router))
  return match?.args.wad
}

/** Native QMS a curve sell paid the trader, read from the Trade log: the gross amount minus the trading fee. */
export function qmsFromCurveSell(receipt: TransactionReceipt, info: TokenInfo, trader: Address): bigint | undefined {
  const logs = parseEventLogs({ abi: launchpadAbi, eventName: 'Trade', logs: receipt.logs })
  const match = logs.find((log) => same(log.address, info.launchpad) && same(log.args.token, info.token) && same(log.args.trader, trader) && !log.args.isBuy)
  return match ? match.args.qmsAmount - match.args.feeQms : undefined
}

/** Fallback: the wallet's native balance change in the receipt's block plus the gas this transaction paid. */
export async function qmsReceivedByBalance(client: Pick<import('viem').PublicClient, 'getBalance'>, receipt: TransactionReceipt, account: Address): Promise<bigint> {
  const [before, after] = await Promise.all([
    client.getBalance({ address: account, blockNumber: receipt.blockNumber - 1n }),
    client.getBalance({ address: account, blockNumber: receipt.blockNumber }),
  ])
  const gas = receipt.gasUsed * receipt.effectiveGasPrice
  const delta = after + gas - before
  return delta > 0n ? delta : 0n
}

/** Native QMS to keep back for gas: a graduating buy can need up to 3M gas, so this is deliberately generous. */
export const GAS_RESERVE_WEI = 5n * 10n ** 16n

/** How much of `received` may be spent in the next leg while the wallet keeps its gas reserve. Never more than `received`. */
export function spendable(received: bigint, walletBalance: bigint): bigint {
  const room = walletBalance > GAS_RESERVE_WEI ? walletBalance - GAS_RESERVE_WEI : 0n
  return received < room ? received : room
}

export type SessionStatus = 'leg1-failed' | 'leg1-done' | 'complete'

/** A two-transaction trade kept in the browser so it can be resumed after a failure or a closed tab. */
export interface Session {
  id: string
  account: Address
  direction: 'buy' | 'sell'
  asset: AssetSymbol
  token: Address
  symbol: string
  targetKind: 'curve' | 'dex'
  /** Raw amount of the first input (asset units for a buy, launchpad tokens for a sell). */
  amountIn: string
  /** Native QMS the first leg produced, in wei. */
  received?: string
  status: SessionStatus
  hashes: { approve?: string; swap?: string; trade?: string }
  createdAt: number
}

const sessionKey = (account: string, token: string) => `qms-pad:multi-asset:${account.toLowerCase()}:${token.toLowerCase()}`

export function loadSession(account: Address, token: Address): Session | undefined {
  try {
    const raw = window.localStorage.getItem(sessionKey(account, token))
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as Session
    return parsed.status === 'complete' ? undefined : parsed
  } catch {
    return undefined
  }
}

export function saveSession(session: Session): void {
  try {
    window.localStorage.setItem(sessionKey(session.account, session.token), JSON.stringify(session))
  } catch {
    // Storage can be unavailable (private mode); the trade still works, only Resume is lost.
  }
}

export function clearSession(account: Address, token: Address): void {
  try {
    window.localStorage.removeItem(sessionKey(account, token))
  } catch {
    // ignore
  }
}
