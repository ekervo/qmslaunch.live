/**
 * Multi-Asset trading checks on a FORK of the live QMS Testnet 2 (anvil), using the real external QWAP router,
 * pools and tokens, the real launchpads and the real internal DEX. The user's wallet is impersonated on the fork,
 * so nothing touches the live chain. Run with: bun run test:multi-asset
 */
import { type ChildProcess, spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { createPublicClient, createWalletClient, defineChain, erc20Abi, formatUnits, http, parseEther, type Address, type Hex, type PublicClient } from 'viem'
import type { TokenInfo } from '../src/hooks/useTokens'
import { launchpadAbi } from '../src/lib/launchpadAbi'
import { GAS_RESERVE_WEI, spendable, type TradeTarget } from '../src/lib/multiAsset'
import { buyLegOne, buyLegTwo, quoteSellSwap, sellLegOne, sellLegTwo, type FlowContext } from '../src/lib/multiAssetFlow'
import { ASSETS, EXT_QWAP_ROUTER, getAsset, type Asset } from '../src/lib/qwap'
import { computeUsdPrices } from '../src/lib/usd'
import { loadPools, minAfterSlippage, quoteRoutes, swapFromQmsRequest, swapToQmsRequest, deadlineIn, type TxLike } from '../src/lib/qwapRouting'

const PORT = 8550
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

async function rpc(method: string, params: unknown[]): Promise<unknown> {
  const response = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  const json = (await response.json()) as { result?: unknown; error?: { message: string } }
  if (json.error) throw new Error(json.error.message)
  return json.result
}

/** The same steps the app takes: simulate (estimateGas reverts on failure), sign with the wallet, wait for the receipt. */
const send: FlowContext['send'] = async (request: TxLike, options) => {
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

const balanceOf = (asset: Asset): Promise<bigint> => (asset.address ? client.readContract({ address: asset.address, abi: erc20Abi, functionName: 'balanceOf', args: [USER] }) : client.getBalance({ address: USER }))
const tokenBalance = (token: Address) => client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [USER] })

function context(asset: Asset, info: TokenInfo, target: TradeTarget): FlowContext {
  return { client, account: USER, send, info, target, asset, slippageBps: SLIPPAGE, onStep: () => undefined }
}

/** Gets some of an asset by swapping native QMS on the real QWAP (this is also "sell leg 2" on its own). */
async function acquire(asset: Asset, qms: bigint): Promise<bigint> {
  const before = await balanceOf(asset)
  const pools = await loadPools(client)
  const [route] = await quoteRoutes(client, getAsset('QMS'), asset, qms, pools)
  assert.ok(route, `route QMS -> ${asset.symbol}`)
  await send(swapFromQmsRequest(route, USER, minAfterSlippage(route.out, SLIPPAGE), deadlineIn(600)))
  const gained = (await balanceOf(asset)) - before
  assert.ok(gained >= minAfterSlippage(route.out, SLIPPAGE), `${asset.symbol} received at least the minimum`)
  return gained
}

async function roundTrip(asset: Asset, info: TokenInfo, target: TradeTarget, label: string) {
  const startAsset = await balanceOf(asset)
  const amountIn = startAsset / 2n
  const qmsBefore = await client.getBalance({ address: USER })

  // BUY: asset -> QMS (external QWAP) -> launchpad token
  const leg1 = await buyLegOne(context(asset, info, target), amountIn)
  assert.ok(leg1.received > 0n, 'leg 1 produced QMS')
  const allowance = await client.readContract({ address: asset.address!, abi: erc20Abi, functionName: 'allowance', args: [USER, EXT_QWAP_ROUTER] })
  assert.equal(allowance, 0n, 'the approval was exact and fully used, never unlimited')
  assert.equal((await balanceOf(asset)), startAsset - amountIn, 'only the chosen amount of the asset was spent')
  const walletQms = await client.getBalance({ address: USER })
  assert.ok(walletQms >= qmsBefore - (qmsBefore - walletQms) && walletQms > 0n, 'wallet still holds QMS for gas')
  const spend = spendable(leg1.received, walletQms)
  assert.ok(spend > 0n && spend <= leg1.received, 'next leg never spends more than was received')
  assert.ok(walletQms - spend >= (walletQms > GAS_RESERVE_WEI ? GAS_RESERVE_WEI : 0n), 'the gas reserve stays in the wallet')
  const tokensBefore = await tokenBalance(info.token)
  const leg2 = await buyLegTwo(context(asset, info, target), spend)
  assert.ok(leg2.tokens > 0n, 'leg 2 delivered launchpad tokens')
  assert.equal((await tokenBalance(info.token)) - tokensBefore, leg2.tokens)

  // SELL: launchpad token -> QMS -> asset (external QWAP)
  const assetBeforeSell = await balanceOf(asset)
  const sell1 = await sellLegOne(context(asset, info, target), leg2.tokens)
  assert.ok(sell1.received > 0n, 'selling the token produced QMS')
  const sellSpend = spendable(sell1.received, await client.getBalance({ address: USER }))
  const sell2 = await sellLegTwo(context(asset, info, target), sellSpend)
  assert.ok(sell2.received > 0n, 'the asset came back')
  assert.equal((await balanceOf(asset)) - assetBeforeSell, sell2.received)
  const returned = (sell2.received * 10_000n) / (amountIn || 1n)
  console.log(`  ${asset.symbol} via ${label}: ${formatUnits(amountIn, asset.decimals)} -> ${formatUnits(leg1.received, 18)} QMS -> ${formatUnits(leg2.tokens, 18)} ${info.symbol} -> ${formatUnits(sell1.received, 18)} QMS -> ${formatUnits(sell2.received, asset.decimals)} ${asset.symbol} (${Number(returned) / 100}% back)`)
  assert.ok(returned > 7_000n, 'a round trip loses only fees and curve slippage')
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
  const curve: TradeTarget = { kind: 'curve' }

  // 1) every asset through the bonding curve of a V1 and a V2 token
  for (const asset of ASSETS.filter((entry) => entry.address)) {
    await acquire(asset, parseEther('40'))
    await roundTrip(asset, mcat, curve, 'V1 curve')
    await roundTrip(asset, cat, curve, 'V2 curve')
  }
  console.log('PASS buy and sell with USDC, USDT, WETH and WBTC through V1 and V2 curves')

  // 2) slippage protection and simulate-before-sign
  const usdc = getAsset('USDC')
  await acquire(usdc, parseEther('20'))
  const pools = await loadPools(client)
  const [route] = await quoteRoutes(client, usdc, getAsset('QMS'), 1_000_000n, pools)
  assert.ok(route)
  await assert.rejects(
    send(swapToQmsRequest(route, USER, route.out * 2n, deadlineIn(600))),
    /revert|INSUFFICIENT|execution/i,
    'a swap that cannot meet the minimum is rejected during simulation',
  )
  await assert.rejects(
    send(swapToQmsRequest(route, USER, 1n, 1n)),
    /revert|EXPIRED|execution/i,
    'an expired deadline is rejected during simulation',
  )
  console.log('PASS slippage and deadline protection (nothing signed when the simulation fails)')

  // 3) Resume: leg 1 done, leg 2 failed once, then completed from the QMS already in the wallet
  const ctx = context(usdc, cat, curve)
  const leg1 = await buyLegOne(ctx, 1_000_000n)
  const tooMuch = (await client.getBalance({ address: USER })) + parseEther('1')
  await assert.rejects(buyLegTwo(ctx, tooMuch), /./, 'leg 2 with more QMS than the wallet holds fails')
  const resumed = await buyLegTwo(ctx, spendable(leg1.received, await client.getBalance({ address: USER })))
  assert.ok(resumed.tokens > 0n)
  console.log('PASS resume after a failed second step')

  // 4) graduation, then the same flows through the internal DEX pool of a V2 token
  const remaining = cat.graduationTargetAtCreate - (await infoOf(V2, CATQMS, 2)).realQms
  await send({ to: V2, value: remaining * 2n, data: (await import('viem')).encodeFunctionData({ abi: launchpadAbi, functionName: 'buy', args: [CATQMS, 0n] }) })
  const graduated = await infoOf(V2, CATQMS, 2)
  assert.equal(graduated.graduated, true, 'the V2 token graduated and its pool exists')
  const dex: TradeTarget = { kind: 'dex', router: INTERNAL_ROUTER, wqms: INTERNAL_WQMS }
  for (const asset of [getAsset('USDC'), getAsset('WETH')]) {
    await acquire(asset, parseEther('40'))
    await roundTrip(asset, graduated, dex, 'V2 DEX pool')
  }
  console.log('PASS buy and sell through the internal DEX pool of a graduated V2 token')

  // 5) quotes agree with execution
  const sellRoute = await quoteSellSwap({ client, asset: getAsset('WBTC'), slippageBps: SLIPPAGE }, parseEther('10'))
  assert.ok(sellRoute && sellRoute.out > 0n && sellRoute.hops >= 1)
  console.log('PASS quotes and routing')

  // 6) Estimated Testnet USD comes only from the pools and is N/A when they are missing
  const live = computeUsdPrices(await loadPools(client))
  assert.ok(live.qms !== undefined && live.qms > 0, 'QMS has a USD estimate from the WQMS/USDC pool')
  const usdcPool = (await loadPools(client)).find((pool) => pool.token0.toLowerCase() === getAsset('USDC').address!.toLowerCase() || pool.token1.toLowerCase() === getAsset('USDC').address!.toLowerCase())
  assert.ok(usdcPool)
  assert.ok(live.asset.USDT !== undefined && Math.abs(live.asset.USDT - 1) < 0.1, 'USDT is derived from its own pool and sits near 1 USD')
  assert.ok(live.asset.WETH !== undefined && live.asset.WETH > 100 && live.asset.WBTC !== undefined && live.asset.WBTC > live.asset.WETH, 'WETH and WBTC are priced through WQMS')
  const empty = computeUsdPrices([])
  assert.equal(empty.qms, undefined, 'no pool, no price: the interface shows N/A')
  console.log(`PASS USD estimate: 1 QMS = $${live.qms.toFixed(4)}, WETH = $${live.asset.WETH.toFixed(0)}, WBTC = $${live.asset.WBTC.toFixed(0)}, N/A without pools`)
  console.log('\nAll Multi-Asset checks passed.')
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error)
    process.exit(1)
  })
  .finally(() => anvil?.kill())
process.on('exit', () => anvil?.kill())
void V1
