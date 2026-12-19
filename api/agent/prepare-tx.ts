import type { VercelRequest, VercelResponse } from '@vercel/node'
import { BaseError, encodeFunctionData, erc20Abi, formatEther, getAddress, isAddress, parseUnits, toHex, type Address, type Hex } from 'viem'
import { launchpadAbi } from '../../src/lib/launchpadAbi.js'
import { encodeMetadata } from '../../src/lib/metadata.js'
import { CHAIN_ID, EXPLORER_URL, LAUNCHPAD_ADDRESS, LAUNCHPAD_V2_ADDRESS, ROUTER_ADDRESS, RPC_URL, dexRouterAbi, getClient } from '../_lib/config.js'
import { isDexHidden } from '../_lib/denylist.js'
import { dexStatus, readDexPool, type DexPool } from '../_lib/dex.js'
import {
  HttpError,
  clientIp,
  handlePreflight,
  rateLimit,
  readBody,
  requireMethod,
  sendError,
  sendJson,
  setPublicCors,
} from '../_lib/http.js'
import { findLaunch, readTokens } from '../_lib/tokens.js'

/**
 * POST /api/agent/prepare-tx
 *
 * Builds UNSIGNED transactions on QMS Testnet 2 for autonomous agents. Nothing is signed or sent here and no
 * key is ever accepted: the agent signs `tx` with its own wallet and broadcasts it to `rpcUrl`.
 */

const MAX_NAME = 32
const MAX_SYMBOL = 10
const MAX_DESCRIPTION = 256
const MAX_QMS = 1_000_000n * 10n ** 18n
const DEFAULT_SLIPPAGE_BPS = 100
const RATE_LIMIT = 60

interface UnsignedTx {
  from?: Address
  to: Address
  data: Hex
  value: Hex
  gas?: Hex
}

function readAddress(value: unknown, label: string): Address {
  if (typeof value !== 'string' || !isAddress(value)) throw new HttpError(400, 'invalid_address', `${label} must be a 0x address.`)
  return getAddress(value)
}

/** A plain decimal string or number such as "1.5". Rejects signs, exponents and more than 18 decimals. */
function readAmount(value: unknown, label: string, max: bigint = MAX_QMS): bigint {
  const text = typeof value === 'number' ? String(value) : value
  if (typeof text !== 'string' || !/^\d+(\.\d{1,18})?$/.test(text.trim())) {
    throw new HttpError(400, 'invalid_amount', `${label} must be a positive decimal such as "1.5" (up to 18 decimals).`)
  }
  const amount = parseUnits(text.trim(), 18)
  if (amount <= 0n) throw new HttpError(400, 'invalid_amount', `${label} must be greater than zero.`)
  if (amount > max) throw new HttpError(400, 'invalid_amount', `${label} is above the sanity limit of ${formatEther(max)}.`)
  return amount
}

function readOptionalAmount(value: unknown, label: string): bigint | undefined {
  return value === undefined || value === null || value === '' ? undefined : readAmount(value, label, 10n ** 36n)
}

function readSlippage(value: unknown): bigint {
  if (value === undefined || value === null) return BigInt(DEFAULT_SLIPPAGE_BPS)
  const bps = Number(value)
  if (!Number.isInteger(bps) || bps < 0 || bps > 5_000) throw new HttpError(400, 'invalid_slippage', 'slippageBps must be an integer from 0 to 5000.')
  return BigInt(bps)
}

function optionalText(value: unknown, label: string, max: number): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') throw new HttpError(400, 'invalid_field', `${label} must be a string.`)
  const trimmed = value.trim()
  if (trimmed.length > max) throw new HttpError(400, 'invalid_field', `${label} must be ${max} characters or fewer.`)
  return trimmed === '' ? undefined : trimmed
}

async function simulate(tx: UnsignedTx) {
  if (!tx.from) return null
  try {
    const gas = await getClient().estimateGas({ account: tx.from, to: tx.to, data: tx.data, value: BigInt(tx.value) })
    tx.gas = toHex((gas * 13n) / 10n)
    return { ok: true, gas: gas.toString() }
  } catch (error) {
    return { ok: false, error: error instanceof BaseError ? error.shortMessage : 'The simulation failed.' }
  }
}

/** The launchpad record of a token (V2 first, then V1) with its owning launchpad, or undefined when unknown. */
type LaunchInfo = Awaited<ReturnType<typeof findLaunch>>

async function readLaunch(tokenAddress: Address) {
  return findLaunch(tokenAddress)
}

function readVenue(value: unknown): 'curve' | 'dex' | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (value === 'curve' || value === 'dex') return value
  throw new HttpError(400, 'invalid_venue', 'venue must be "curve" or "dex".')
}

function readDeadline(value: unknown): bigint {
  const seconds = value === undefined || value === null ? 1200 : Number(value)
  if (!Number.isInteger(seconds) || seconds < 60 || seconds > 3600) {
    throw new HttpError(400, 'invalid_deadline', 'deadlineSeconds must be an integer from 60 to 3600.')
  }
  return BigInt(Math.floor(Date.now() / 1000) + seconds)
}

/**
 * Graduated tokens whose liquidity is still in the legacy pool (the pair QMSFactoryV2 shipped first, which has
 * no swap function) cannot be traded. Report that instead of building a transaction that would revert.
 */
async function legacyPoolError(pair: Address): Promise<HttpError> {
  const dex = await dexStatus()
  return new HttpError(
    409,
    'token_graduated',
    dex.configured
      ? 'Graduated DEX Swap pending Router V2 upgrade. This token has no liquidity on the new DEX, and its legacy QWAP pair has no swap function.'
      : 'Graduated DEX Swap pending Router V2 upgrade. The bonding curve is closed and the QWAP pair has no swap function yet.',
    {
      pair,
      router: ROUTER_ADDRESS,
      dexSwap: {
        supported: false,
        newDexConfigured: dex.configured,
        reason: 'Legacy QMSFactoryV2 pairs expose getReserves and mint only; the legacy QMSRouterV2 exposes addLiquidityETH only.',
      },
    },
  )
}

function curveFullError(launchpad: Address): HttpError {
  return new HttpError(409, 'pending_graduation', 'The curve is full. Call graduate(token) on the launchpad to move it to the DEX.', { launchpad })
}

async function tokenLabel(tokenAddress: Address, launch: LaunchInfo) {
  if (launch) return { name: launch.name, symbol: launch.symbol }
  const client = getClient()
  const [name, symbol] = await Promise.all([
    client.readContract({ address: tokenAddress, abi: erc20Abi, functionName: 'name' }).catch(() => 'Unknown token'),
    client.readContract({ address: tokenAddress, abi: erc20Abi, functionName: 'symbol' }).catch(() => '?'),
  ])
  return { name, symbol }
}

/** Price impact of trading `amountIn` for `amountOut` against the given reserves, in percent (includes the 0.3% fee). */
function priceImpactPct(amountIn: bigint, amountOut: bigint, reserveIn: bigint, reserveOut: bigint): number {
  if (reserveIn === 0n || reserveOut === 0n || amountIn === 0n) return 0
  const ideal = (amountIn * reserveOut) / reserveIn
  if (ideal === 0n) return 0
  return Math.max(0, Number(((ideal - amountOut) * 10_000n) / ideal) / 100)
}

/** Unsigned swap on the new UniswapV2-compatible router: ETH (native QMS) in, token out. */
async function dexBuy(body: Record<string, unknown>, tokenAddress: Address, launch: LaunchInfo, pool: DexPool) {
  const dex = await dexStatus()
  const router = dex.router
  if (!router) throw new HttpError(503, 'dex_not_configured', 'The new DEX router is not configured on this deployment.')
  const amount = readAmount(body.amountQms, 'amountQms')
  const account = body.account === undefined ? undefined : readAddress(body.account, 'account')
  const recipient = body.recipient === undefined ? account : readAddress(body.recipient, 'recipient')
  if (!recipient) throw new HttpError(400, 'invalid_address', 'DEX swaps need `account` (the signer) or `recipient`, the wallet that receives the tokens.')
  const slippage = readSlippage(body.slippageBps)
  const explicitMin = readOptionalAmount(body.minTokensOut, 'minTokensOut')
  const deadline = readDeadline(body.deadlineSeconds)
  const path = [dex.wqms, tokenAddress]

  const amounts = await getClient().readContract({ address: router, abi: dexRouterAbi, functionName: 'getAmountsOut', args: [amount, path] })
  const tokensOut = amounts[amounts.length - 1] ?? 0n
  if (tokensOut === 0n) throw new HttpError(422, 'no_output', 'This amount would buy no tokens.')
  const minTokensOut = explicitMin ?? (tokensOut * (10_000n - slippage)) / 10_000n
  const label = await tokenLabel(tokenAddress, launch)

  const tx: UnsignedTx = {
    from: account,
    to: router,
    data: encodeFunctionData({ abi: dexRouterAbi, functionName: 'swapExactETHForTokens', args: [minTokensOut, path, recipient, deadline] }),
    value: toHex(amount),
  }
  const impact = priceImpactPct(amount, tokensOut, pool.qmsReserve, pool.tokenReserve)
  const warnings: string[] = []
  if (explicitMin !== undefined && explicitMin > tokensOut) warnings.push('minTokensOut is above the current quote, so the transaction will likely revert.')
  if (impact >= 5) warnings.push(`High price impact: about ${impact}% (the pool is shallow).`)

  return {
    route: 'dex' as const,
    tx,
    summary: `Swap ${formatEther(amount)} QMS for about ${formatEther(tokensOut)} ${label.symbol} on the QWAP pool (0.3% fee).`,
    details: {
      action: 'buy',
      venue: 'dex',
      token: { address: tokenAddress, ...label },
      pair: pool.pair,
      router,
      amountQms: formatEther(amount),
      expectedTokensOut: formatEther(tokensOut),
      minTokensOut: formatEther(minTokensOut),
      priceImpactPct: impact,
      recipient,
      deadline: deadline.toString(),
      path,
    },
    warnings,
    simulation: await simulate(tx),
  }
}

/** Unsigned swap on the new router: token in, native QMS out. Needs the router to be approved first. */
async function dexSell(body: Record<string, unknown>, tokenAddress: Address, launch: LaunchInfo, pool: DexPool) {
  const dex = await dexStatus()
  const router = dex.router
  if (!router) throw new HttpError(503, 'dex_not_configured', 'The new DEX router is not configured on this deployment.')
  const amount = readAmount(body.tokenAmount, 'tokenAmount', 10n ** 27n)
  const account = body.account === undefined ? undefined : readAddress(body.account, 'account')
  const recipient = body.recipient === undefined ? account : readAddress(body.recipient, 'recipient')
  if (!recipient) throw new HttpError(400, 'invalid_address', 'DEX swaps need `account` (the signer) or `recipient`, the wallet that receives the QMS.')
  const slippage = readSlippage(body.slippageBps)
  const explicitMin = readOptionalAmount(body.minQmsOut, 'minQmsOut')
  const deadline = readDeadline(body.deadlineSeconds)
  const path = [tokenAddress, dex.wqms]

  const client = getClient()
  const amounts = await client.readContract({ address: router, abi: dexRouterAbi, functionName: 'getAmountsOut', args: [amount, path] })
  const qmsOut = amounts[amounts.length - 1] ?? 0n
  if (qmsOut === 0n) throw new HttpError(422, 'no_output', 'This amount would return no QMS.')
  const minQmsOut = explicitMin ?? (qmsOut * (10_000n - slippage)) / 10_000n
  const label = await tokenLabel(tokenAddress, launch)

  const tx: UnsignedTx = {
    from: account,
    to: router,
    data: encodeFunctionData({ abi: dexRouterAbi, functionName: 'swapExactTokensForETH', args: [amount, minQmsOut, path, recipient, deadline] }),
    value: '0x0',
  }
  const approval: UnsignedTx = {
    from: account,
    to: tokenAddress,
    data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [router, amount] }),
    value: '0x0',
  }
  let approvalNeeded = true
  let simulation: Awaited<ReturnType<typeof simulate>> = null
  if (account) {
    const allowance = await client.readContract({ address: tokenAddress, abi: erc20Abi, functionName: 'allowance', args: [account, router] })
    approvalNeeded = allowance < amount
    simulation = approvalNeeded
      ? { ok: false, error: 'Not simulated: send the approval in `requires` first, then call this endpoint again.' }
      : await simulate(tx)
  }
  const impact = priceImpactPct(amount, qmsOut, pool.tokenReserve, pool.qmsReserve)
  const warnings: string[] = []
  if (explicitMin !== undefined && explicitMin > qmsOut) warnings.push('minQmsOut is above the current quote, so the transaction will likely revert.')
  if (impact >= 5) warnings.push(`High price impact: about ${impact}% (the pool is shallow).`)

  return {
    route: 'dex' as const,
    tx,
    requires: approvalNeeded
      ? [{ reason: `Approve the router to spend ${formatEther(amount)} ${label.symbol}. Skip if the allowance is already enough.`, tx: approval }]
      : [],
    summary: `Swap ${formatEther(amount)} ${label.symbol} for about ${formatEther(qmsOut)} QMS on the QWAP pool (0.3% fee).`,
    details: {
      action: 'sell',
      venue: 'dex',
      token: { address: tokenAddress, ...label },
      pair: pool.pair,
      router,
      tokenAmount: formatEther(amount),
      expectedQmsOut: formatEther(qmsOut),
      minQmsOut: formatEther(minQmsOut),
      priceImpactPct: impact,
      recipient,
      deadline: deadline.toString(),
      path,
    },
    warnings,
    simulation,
  }
}

/**
 * Which market to use. The curve wins while it is open. DEX swaps are offered ONLY for tokens that graduated through
 * Launchpad V2 (their pair is created and funded at graduation) and that are not on the denylist. Tokens from the
 * immutable Launchpad V1 never get V2 swaps: they keep trading on their curve and answer 409 token_graduated after
 * graduation, even if someone created a pool for them on the new DEX.
 */
async function chooseVenue(body: Record<string, unknown>, tokenAddress: Address) {
  const venue = readVenue(body.venue)
  const launch = await readLaunch(tokenAddress)
  if (!launch) {
    throw new HttpError(404, 'token_not_found', 'This token was not launched on the QMS launchpad, so it cannot be traded through this API.')
  }
  const curveOpen = !launch.graduated && launch.realQms < launch.graduationTargetAtCreate
  if (curveOpen && venue !== 'dex') return { kind: 'curve' as const, launch }

  // The V1 rule comes first: a graduated V1 token is always the legacy 409, whatever the caller asked for.
  if (launch.version === 1) {
    if (launch.graduated) throw await legacyPoolError(launch.pair)
    throw new HttpError(409, 'dex_not_supported', 'Tokens launched on Launchpad V1 trade only on their bonding curve.', {
      launchpadVersion: 1,
    })
  }

  // Launchpad V2 from here on.
  const hidden = isDexHidden(tokenAddress, launch.pair)
  if (launch.graduated && !hidden) {
    const pool = await readDexPool(tokenAddress).catch(() => undefined)
    if (pool?.hasLiquidity && pool.pair.toLowerCase() === launch.pair.toLowerCase()) return { kind: 'dex' as const, launch, pool }
  }
  if (venue === 'dex' || launch.graduated) {
    throw new HttpError(409, 'dex_pool_unavailable', launch.graduated ? 'This token has no funded pool on the new DEX.' : 'The DEX pool opens when the bonding curve graduates.', {
      launchpadVersion: 2,
    })
  }
  throw curveFullError(launch.launchpad)
}

async function buy(body: Record<string, unknown>) {
  const tokenAddress = readAddress(body.tokenAddress, 'tokenAddress')
  const choice = await chooseVenue(body, tokenAddress)
  if (choice.kind === 'dex') return dexBuy(body, tokenAddress, choice.launch, choice.pool)
  return curveBuy(body, tokenAddress, choice.launch)
}

async function sell(body: Record<string, unknown>) {
  const tokenAddress = readAddress(body.tokenAddress, 'tokenAddress')
  const choice = await chooseVenue(body, tokenAddress)
  if (choice.kind === 'dex') return dexSell(body, tokenAddress, choice.launch, choice.pool)
  return curveSell(body, tokenAddress, choice.launch)
}

async function createToken(body: Record<string, unknown>) {
  const name = optionalText(body.name, 'name', MAX_NAME)
  const symbolInput = optionalText(body.symbol, 'symbol', MAX_SYMBOL)
  if (!name) throw new HttpError(400, 'invalid_field', 'name is required (up to 32 characters).')
  if (!symbolInput || !/^[A-Za-z0-9]{1,10}$/.test(symbolInput)) {
    throw new HttpError(400, 'invalid_field', 'symbol is required: 1 to 10 letters or digits.')
  }
  const symbol = symbolInput.toUpperCase()
  const creator = readAddress(body.creator, 'creator')
  const metadata = encodeMetadata({
    description: optionalText(body.description, 'description', MAX_DESCRIPTION),
    x: optionalText(body.x, 'x', 100),
    telegram: optionalText(body.telegram, 'telegram', 100),
    website: optionalText(body.website, 'website', 200),
  })

  const requested = body.launchpad
  if (requested !== undefined && requested !== null && requested !== '' && requested !== 'v1' && requested !== 'v2') {
    throw new HttpError(400, 'invalid_launchpad', 'launchpad must be "v1" or "v2".')
  }
  if (requested === 'v2' && !LAUNCHPAD_V2_ADDRESS) throw new HttpError(400, 'launchpad_v2_not_configured', 'Launchpad V2 is not configured on this deployment.')
  // New tokens default to Launchpad V2 when it is configured: only V2 tokens can graduate into the new DEX.
  const useV2 = requested === 'v2' || (requested !== 'v1' && Boolean(LAUNCHPAD_V2_ADDRESS))
  const launchpad = useV2 && LAUNCHPAD_V2_ADDRESS ? LAUNCHPAD_V2_ADDRESS : LAUNCHPAD_ADDRESS
  const client = getClient()
  const creationFee = await client.readContract({ address: launchpad, abi: launchpadAbi, functionName: 'creationFee' })
  const data =
    metadata === ''
      ? encodeFunctionData({ abi: launchpadAbi, functionName: 'createToken', args: [name, symbol] })
      : encodeFunctionData({ abi: launchpadAbi, functionName: 'createTokenWithMetadata', args: [name, symbol, metadata] })
  const tx: UnsignedTx = { from: creator, to: launchpad, data, value: toHex(creationFee) }

  const warnings: string[] = []
  const existing = await readTokens().then((tokens) => tokens.find((token) => token.symbol.toUpperCase() === symbol)).catch(() => undefined)
  if (existing) warnings.push(`The ticker ${symbol} is already used by ${existing.name} (${existing.address}). Tickers are not unique onchain.`)

  return {
    tx,
    summary: `Create ${name} ($${symbol}) on QMS Launchpad ${useV2 ? 'V2' : 'V1'}. Costs ${formatEther(creationFee)} QMS plus gas.`,
    details: { action: 'createToken', launchpad, launchpadVersion: useV2 ? 2 : 1, name, symbol, creationFeeQms: formatEther(creationFee), includesMetadata: metadata !== '' },
    warnings,
    simulation: await simulate(tx),
  }
}

async function curveBuy(body: Record<string, unknown>, tokenAddress: Address, info: NonNullable<LaunchInfo>) {
  const amount = readAmount(body.amountQms, 'amountQms')
  const account = body.account === undefined ? undefined : readAddress(body.account, 'account')
  const slippage = readSlippage(body.slippageBps)
  const explicitMin = readOptionalAmount(body.minTokensOut, 'minTokensOut')


  const [tokensOut, feeQms, qmsUsed, refund, feeBps] = await getClient().readContract({
    address: info.launchpad,
    abi: launchpadAbi,
    functionName: 'quoteBuy',
    args: [tokenAddress, amount],
  })
  if (tokensOut === 0n) throw new HttpError(422, 'no_output', 'This amount would buy no tokens.')
  const minTokensOut = explicitMin ?? (tokensOut * (10_000n - slippage)) / 10_000n

  const tx: UnsignedTx = {
    from: account,
    to: info.launchpad,
    data: encodeFunctionData({ abi: launchpadAbi, functionName: 'buy', args: [tokenAddress, minTokensOut] }),
    value: toHex(amount),
  }
  const warnings: string[] = []
  if (explicitMin !== undefined && explicitMin > tokensOut) warnings.push('minTokensOut is above the current quote, so the transaction will likely revert.')
  if (refund > 0n) warnings.push(`The curve only has room for ${formatEther(qmsUsed)} QMS. ${formatEther(refund)} QMS is refunded and the token graduates.`)

  return {
    route: 'curve' as const,
    tx,
    summary: `Buy ${info.symbol} with ${formatEther(amount)} QMS: about ${formatEther(tokensOut)} ${info.symbol} after a ${Number(feeBps) / 100}% fee.`,
    details: {
      launchpad: info.launchpad,
      launchpadVersion: info.version,
      action: 'buy',
      token: { address: tokenAddress, name: info.name, symbol: info.symbol },
      amountQms: formatEther(amount),
      expectedTokensOut: formatEther(tokensOut),
      minTokensOut: formatEther(minTokensOut),
      feeQms: formatEther(feeQms),
      feeBps: Number(feeBps),
      refundQms: formatEther(refund),
    },
    warnings,
    simulation: await simulate(tx),
  }
}

async function curveSell(body: Record<string, unknown>, tokenAddress: Address, info: NonNullable<LaunchInfo>) {
  const amount = readAmount(body.tokenAmount, 'tokenAmount', 10n ** 27n)
  const account = body.account === undefined ? undefined : readAddress(body.account, 'account')
  const slippage = readSlippage(body.slippageBps)
  const explicitMin = readOptionalAmount(body.minQmsOut, 'minQmsOut')


  const client = getClient()
  const [qmsOut, feeQms, feeBps] = await client.readContract({ address: info.launchpad, abi: launchpadAbi, functionName: 'quoteSell', args: [tokenAddress, amount] })
  if (qmsOut === 0n) throw new HttpError(422, 'no_output', 'This amount cannot be sold on the curve (it is more than has been sold into it).')
  const minQmsOut = explicitMin ?? (qmsOut * (10_000n - slippage)) / 10_000n

  const tx: UnsignedTx = {
    from: account,
    to: info.launchpad,
    data: encodeFunctionData({ abi: launchpadAbi, functionName: 'sell', args: [tokenAddress, amount, minQmsOut] }),
    value: '0x0',
  }

  const approval: UnsignedTx = {
    from: account,
    to: tokenAddress,
    data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [info.launchpad, amount] }),
    value: '0x0',
  }
  let approvalNeeded = true
  let simulation: Awaited<ReturnType<typeof simulate>> = null
  if (account) {
    const allowance = await client.readContract({ address: tokenAddress, abi: erc20Abi, functionName: 'allowance', args: [account, info.launchpad] })
    approvalNeeded = allowance < amount
    // The sell only simulates once the launchpad is approved, so a missing approval is reported instead.
    simulation = approvalNeeded
      ? { ok: false, error: 'Not simulated: send the approval in `requires` first, then call this endpoint again.' }
      : await simulate(tx)
  }

  const warnings: string[] = []
  if (explicitMin !== undefined && explicitMin > qmsOut) warnings.push('minQmsOut is above the current quote, so the transaction will likely revert.')

  return {
    route: 'curve' as const,
    tx,
    requires: approvalNeeded
      ? [
          {
            reason: `Approve the launchpad to spend ${formatEther(amount)} ${info.symbol}. Skip if the allowance is already enough.`,
            tx: approval,
          },
        ]
      : [],
    summary: `Sell ${formatEther(amount)} ${info.symbol} for about ${formatEther(qmsOut)} QMS after a ${Number(feeBps) / 100}% fee.`,
    details: {
      launchpad: info.launchpad,
      launchpadVersion: info.version,
      action: 'sell',
      token: { address: tokenAddress, name: info.name, symbol: info.symbol },
      tokenAmount: formatEther(amount),
      expectedQmsOut: formatEther(qmsOut),
      minQmsOut: formatEther(minQmsOut),
      feeQms: formatEther(feeQms),
      feeBps: Number(feeBps),
    },
    warnings,
    simulation,
  }
}

const USAGE = {
  endpoint: 'POST /api/agent/prepare-tx',
  note: 'Returns unsigned transactions only. Sign and broadcast them with your own wallet.',
  chainId: CHAIN_ID,
  rpcUrl: RPC_URL,
  actions: {
    createToken: { name: 'string (1-32)', symbol: 'string (1-10 letters or digits)', description: 'string (optional, up to 256)', creator: '0x address that will sign' },
    buy: { tokenAddress: '0x', amountQms: 'decimal string', minTokensOut: 'decimal string (optional)', slippageBps: 'integer (optional, default 100)', account: '0x (optional, enables simulation)', venue: '"curve" | "dex" (optional; curve while it is open, DEX after graduation)', recipient: '0x (DEX swaps; defaults to account)', deadlineSeconds: 'integer 60-3600 (DEX swaps, default 1200)' },
    sell: { tokenAddress: '0x', tokenAmount: 'decimal string', minQmsOut: 'decimal string (optional)', slippageBps: 'integer (optional, default 100)', account: '0x (optional, checks allowance and simulates)', venue: 'same as buy', recipient: '0x (DEX swaps; defaults to account)', deadlineSeconds: 'same as buy' },
  },
  example: { action: 'buy', tokenAddress: '0xdf15D473c15C4A2BD7a39759c5e9bD9B4De7A7aD', amountQms: '1' },
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  setPublicCors(res, 'GET, POST')
  if (handlePreflight(req, res)) return
  try {
    requireMethod(req, ['GET', 'POST'])
    if (req.method === 'GET') {
      sendJson(res, 200, USAGE)
      return
    }
    const limit = rateLimit(`prepare:${clientIp(req)}`, RATE_LIMIT, 60_000)
    res.setHeader('X-RateLimit-Remaining', String(limit.remaining))
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds))
      throw new HttpError(429, 'rate_limited', `Too many requests. Try again in ${limit.retryAfterSeconds}s.`)
    }

    const body = readBody(req)
    const action = body.action
    const result =
      action === 'createToken' ? await createToken(body) : action === 'buy' ? await buy(body) : action === 'sell' ? await sell(body) : undefined
    if (!result) throw new HttpError(400, 'invalid_action', 'action must be "createToken", "buy" or "sell".')

    sendJson(res, 200, { chainId: CHAIN_ID, rpcUrl: RPC_URL, explorerUrl: EXPLORER_URL, ...result })
  } catch (error) {
    sendError(res, error)
  }
}
