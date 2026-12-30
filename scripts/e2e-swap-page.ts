/**
 * Swap page checks on a FORK of the live QMS Testnet 2 (anvil): every kind of leg the page can plan (QMS <-> asset,
 * asset <-> asset, QMS <-> launchpad token, asset <-> token, token <-> token), against the real external QWAP, the
 * real launchpads and the real internal DEX. The user's wallet is impersonated on the fork. Run: bun run test:swap-page
 */
import { type ChildProcess, spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { createPublicClient, createWalletClient, defineChain, encodeFunctionData, erc20Abi, formatUnits, http, parseEther, parseUnits, type Address, type Hex, type PublicClient } from 'viem'
import type { TokenInfo } from '../src/hooks/useTokens'
import { launchpadAbi } from '../src/lib/launchpadAbi'
import { spendable, type TradeTarget } from '../src/lib/multiAsset'
import { getAsset } from '../src/lib/qwap'
import type { TxLike } from '../src/lib/qwapRouting'
import { endpointDecimals, endpointKey, endpointSymbol, executeLeg, planLegs, quotePlan, type Endpoint } from '../src/lib/swapPlan'

const PORT = 8551
const RPC = `http://127.0.0.1:${PORT}`
const USER: Address = '0x71EAD9EEC271c44823767544b04dab98AaC230E2'
const V1: Address = '0x4053F9f5f94e0F5925Acc6B025c7C0193948a3E9'
const V2: Address = '0xECcf19d86477F3b19076F66DE5A0c3c0e7D6fcEF'
const MCAT: Address = '0xdf15D473c15C4A2BD7a39759c5e9bD9B4De7A7aD'
const CATQMS: Address = '0x9C853B7909D2799342D0eBb944dd6f37243fdfCb'
const INTERNAL_ROUTER: Address = '0xfD58CC73DFEe8Cd848fEEEDBC6E44f844F5E88F6'
const INTERNAL_WQMS: Address = '0x60341e7303606Ed0E5B94a95B56a2150d2314432'
const SLIPPAGE = 300

const chain = defineChain({ id: 19480, name: 'QMS fork', nativeCurrency: { name: 'QMS', symbol: 'QMS', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } })
const client = createPublicClient({ chain, transport: http(RPC) }) as PublicClient
const wallet = createWalletClient({ account: USER, chain, transport: http(RPC) })
let anvil: ChildProcess | undefined

async function rpc(method: string, params: unknown[]): Promise<void> {
  const response = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  const json = (await response.json()) as { error?: { message: string } }
  if (json.error) throw new Error(json.error.message)
}

const send = async (request: TxLike, options?: { onHash?: (hash: Hex) => void }) => {
  const gas = await client.estimateGas({ account: USER, to: request.to, data: request.data, value: request.value })
  const hash: Hex = await wallet.sendTransaction({ to: request.to, data: request.data, value: request.value, gas: (gas * 130n) / 100n, chain })
  options?.onHash?.(hash)
  const receipt = await client.waitForTransactionReceipt({ hash })
  assert.equal(receipt.status, 'success', `transaction ${hash} reverted`)
  return receipt
}

async function infoOf(launchpad: Address, token: Address, version: 1 | 2): Promise<TokenInfo> {
  const info = await client.readContract({ address: launchpad, abi: launchpadAbi, functionName: 'getTokenInfo', args: [token] })
  return { ...info, launchpad, version }
}

const asset = (symbol: 'QMS' | 'USDC' | 'USDT' | 'WETH' | 'WBTC'): Endpoint => ({ kind: 'asset', asset: getAsset(symbol) })
const token = (info: TokenInfo, target: TradeTarget | undefined = { kind: 'curve' }): Endpoint => ({ kind: 'token', info, target })

const balanceOf = (endpoint: Endpoint): Promise<bigint> =>
  endpoint.kind === 'asset' && !endpoint.asset.address
    ? client.getBalance({ address: USER })
    : client.readContract({ address: endpoint.kind === 'asset' ? (endpoint.asset.address as Address) : endpoint.info.token, abi: erc20Abi, functionName: 'balanceOf', args: [USER] })

/** What the Swap page does: plan, quote, run leg 1, then re-quote and run each later leg with the QMS that arrived. */
async function swap(from: Endpoint, to: Endpoint, amountIn: bigint): Promise<bigint> {
  const legs = planLegs(from, to)
  assert.ok(legs, `${endpointSymbol(from)} -> ${endpointSymbol(to)} can be planned`)
  const quote = await quotePlan({ client, account: USER, slippageBps: SLIPPAGE }, legs, amountIn)
  assert.ok(quote && quote.out > 0n, `${endpointSymbol(from)} -> ${endpointSymbol(to)} has a quote`)
  const before = await balanceOf(to)
  const ctx = { client, account: USER, send, slippageBps: SLIPPAGE, onStep: () => undefined }
  let carry = amountIn
  for (let index = 0; index < legs.length; index++) {
    const leg = legs[index]
    const input = index === 0 ? carry : spendable(carry, await client.getBalance({ address: USER }))
    carry = (await executeLeg(ctx, leg, input)).out
  }
  const gained = (await balanceOf(to)) - before
  const gasOnly = to.kind === 'asset' && !to.asset.address
  if (!gasOnly) assert.equal(gained, carry, 'the wallet received exactly what the last leg reported')
  assert.ok(carry >= quote.min, `received ${carry} is at least the quoted minimum ${quote.min}`)
  console.log(`  ${endpointSymbol(from)} -> ${endpointSymbol(to)} (${legs.length} leg${legs.length > 1 ? 's' : ''}): ${formatUnits(amountIn, endpointDecimals(from))} -> ${formatUnits(carry, endpointDecimals(to))} (quoted ${formatUnits(quote.out, endpointDecimals(to))})`)
  return carry
}

async function main() {
  console.log('Forking the live QMS Testnet 2...')
  anvil = spawn('anvil', ['--fork-url', 'https://rpc.testnet.qms.finance', '--port', String(PORT), '--auto-impersonate', '--silent'], { stdio: 'ignore' })
  for (let attempt = 0; attempt < 60; attempt++) {
    if (await client.getChainId().then((id) => id === 19480).catch(() => false)) break
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  await rpc('anvil_setBalance', [USER, '0x' + parseEther('6000').toString(16)])

  const mcat = await infoOf(V1, MCAT, 1)
  const cat = await infoOf(V2, CATQMS, 2)

  // planning rules
  assert.equal(planLegs(asset('QMS'), asset('QMS')), undefined, 'the same token on both sides')
  assert.equal(planLegs(token(cat), token(cat)), undefined, 'the same launchpad token on both sides')
  assert.equal(planLegs(asset('QMS'), { kind: 'token', info: cat, target: undefined }), undefined, 'a token with no venue cannot be swapped')
  assert.deepEqual(planLegs(asset('QMS'), asset('USDC'))?.map((leg) => leg.type), ['qms-to-asset'])
  assert.deepEqual(planLegs(asset('USDC'), asset('WETH'))?.map((leg) => leg.type), ['asset-to-asset'])
  assert.deepEqual(planLegs(asset('USDC'), token(cat))?.map((leg) => leg.type), ['asset-to-qms', 'token-buy'])
  assert.deepEqual(planLegs(token(cat), asset('USDT'))?.map((leg) => leg.type), ['token-sell', 'qms-to-asset'])
  assert.deepEqual(planLegs(token(cat), token(mcat))?.map((leg) => leg.type), ['token-sell', 'token-buy'])
  assert.equal(endpointKey(token(cat)), CATQMS.toLowerCase())
  console.log('PASS planning rules')

  // single-leg swaps through the external QWAP
  await swap(asset('QMS'), asset('USDC'), parseEther('40'))
  await swap(asset('QMS'), asset('WETH'), parseEther('40'))
  const usdc = await balanceOf(asset('USDC'))
  await swap(asset('USDC'), asset('WETH'), usdc / 2n)
  await swap(asset('USDC'), asset('USDT'), usdc / 4n)
  await swap(asset('WETH'), asset('QMS'), (await balanceOf(asset('WETH'))) / 2n)
  console.log('PASS QMS <-> asset and asset <-> asset')

  // QMS <-> launchpad token, then token <-> token through QMS
  const boughtCat = await swap(asset('QMS'), token(cat), parseEther('20'))
  await swap(token(cat), asset('QMS'), boughtCat / 2n)
  await swap(asset('QMS'), token(mcat), parseEther('20'))
  await swap(token(cat), token(mcat), (await balanceOf(token(cat))) / 2n)
  await swap(token(mcat), token(cat), (await balanceOf(token(mcat))) / 3n)
  console.log('PASS QMS <-> launchpad token and token <-> token (V2 curve <-> V1 curve)')

  // asset <-> launchpad token (two legs each way)
  await swap(asset('USDT'), token(cat), (await balanceOf(asset('USDT'))) / 2n)
  await swap(token(cat), asset('WETH'), (await balanceOf(token(cat))) / 3n)
  await swap(token(mcat), asset('USDC'), (await balanceOf(token(mcat))) / 2n)
  console.log('PASS asset <-> launchpad token')

  // the V2 token graduates; then the same boxes work against its internal DEX pool
  const open = await infoOf(V2, CATQMS, 2)
  await send({ to: V2, value: (open.graduationTargetAtCreate - open.realQms) * 2n, data: encodeFunctionData({ abi: launchpadAbi, functionName: 'buy', args: [CATQMS, 0n] }) })
  const graduated = await infoOf(V2, CATQMS, 2)
  assert.equal(graduated.graduated, true)
  const dex: TradeTarget = { kind: 'dex', router: INTERNAL_ROUTER, wqms: INTERNAL_WQMS }
  const bought = await swap(asset('QMS'), token(graduated, dex), parseEther('30'))
  await swap(token(graduated, dex), asset('QMS'), bought / 2n)
  await swap(asset('USDC'), token(graduated, dex), parseUnits('5', 6))
  await swap(token(graduated, dex), asset('WBTC'), (await balanceOf(token(graduated, dex))) / 4n)
  await swap(token(graduated, dex), token(mcat), (await balanceOf(token(graduated, dex))) / 4n)
  console.log('PASS graduated V2 token through its pool (QMS, asset and token <-> token)')

  console.log('\nAll Swap page checks passed.')
}

main()
  .catch((error) => {
    console.error('FAILED:', error)
    process.exitCode = 1
  })
  .finally(() => {
    anvil?.kill()
  })
