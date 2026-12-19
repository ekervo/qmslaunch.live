import { BaseError, RawContractError, UserRejectedRequestError, decodeErrorResult, type Hex } from 'viem'
import { launchpadAbi } from './launchpadAbi'

export class UserCancelledError extends Error {
  constructor() {
    super('Transaction cancelled.')
  }
}

const CONTRACT_ERRORS: Record<string, string> = {
  IncorrectCreationFee: 'The creation fee changed. Refresh and try again.',
  InvalidNameLength: 'Token name must be 1 to 64 characters.',
  InvalidSymbolLength: 'Token symbol must be 1 to 16 characters.',
  UnknownToken: 'This token is not registered on the launchpad.',
  AlreadyGraduated: 'This token has already graduated to QWAP.',
  CurveClosed: 'The curve is full. Graduate this token to QWAP to continue.',
  ZeroAmount: 'Enter an amount greater than zero.',
  ZeroTokensOut: 'That amount is too small to buy any tokens.',
  SlippageExceeded: 'Price moved beyond your slippage tolerance. Raise slippage or retry.',
  TooManyTokens: 'You are selling more tokens than the curve has sold.',
  InsufficientCurveReserves: 'The curve does not hold enough QMS for this sale.',
  QmsTransferFailed: 'A QMS payout failed. Check the recipient can receive QMS.',
  RefundFailed: 'Your wallet could not receive the refund of excess QMS.',
  NotEligibleForGraduation: 'This token has not reached the graduation target yet.',
  InsufficientGraduationGas: 'Gas limit too low to graduate. Retry with a higher gas limit.',
  InvalidLiquidityResult: 'QWAP rejected the liquidity deposit.',
  ZeroAddress: 'The QWAP factory did not return a trading pair, so the token cannot be created. The factory\'s createPair function is not working (see Docs, FAQ).',
  NoPendingCreatorFees: 'You have no creator fees to claim.',
}

const isHex = (value: unknown): value is Hex => typeof value === 'string' && /^0x[0-9a-fA-F]*$/.test(value)

function extractRevertData(error: BaseError): Hex | undefined {
  const raw = error.walk((e) => e instanceof RawContractError)
  if (raw instanceof RawContractError) {
    const data = raw.data
    if (isHex(data)) return data
    if (data && typeof data === 'object' && 'data' in data && isHex(data.data)) return data.data
  }
  // eth_estimateGas failures carry the revert data on the RPC error instead.
  const carrier = error.walk((e) => typeof e === 'object' && e !== null && 'data' in e && isHex((e as { data?: unknown }).data) && (e as { data: string }).data.length >= 10)
  if (carrier && typeof carrier === 'object' && 'data' in carrier && isHex(carrier.data)) return carrier.data
  return undefined
}

/** Turn any wallet, RPC or contract failure into one short, actionable message. */
export function parseTxError(error: unknown): string {
  if (error instanceof UserCancelledError) return error.message
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) return 'Transaction cancelled.'
    const data = extractRevertData(error)
    if (data) {
      try {
        const decoded = decodeErrorResult({ abi: launchpadAbi, data })
        return CONTRACT_ERRORS[decoded.errorName] ?? `Transaction reverted: ${decoded.errorName}.`
      } catch {
        // fall through to message matching
      }
    }
    const message = error.shortMessage.toLowerCase()
    if (message.includes('insufficient funds') || message.includes('exceeds the balance')) {
      return 'Not enough QMS for this amount plus gas. Use the faucet to top up.'
    }
    if (message.includes('user rejected') || message.includes('denied')) return 'Transaction cancelled.'
    // Revert strings from the QWAP pool, router and pair (UniswapV2-style).
    if (message.includes('insufficient_output_amount') || message.includes('excessive_input_amount') || message.includes('insufficient_token_received')) {
      return 'The price moved beyond your slippage tolerance. Raise slippage or retry.'
    }
    if (message.includes('qmsrouterv2: expired')) return 'The swap deadline passed. Try again.'
    if (message.includes('insufficient_liquidity')) return 'The pool does not have enough liquidity for this swap.'
    if (message.includes('transferhelper') || message.includes('transfer_failed') || message.includes('transfer amount exceeds allowance')) {
      return 'The token transfer failed. Check your balance and approval, then retry.'
    }
    return error.shortMessage
  }
  if (error instanceof Error) {
    const message = error.message.toLowerCase()
    if (message.includes('user rejected') || message.includes('user denied')) return 'Transaction cancelled.'
    return error.message
  }
  return 'Something went wrong. Please try again.'
}

export function isUserCancel(error: unknown): boolean {
  return parseTxError(error) === 'Transaction cancelled.'
}
