/**
 * End-to-end check of the DEX gating rules on a throwaway local chain (anvil, chain id 19480):
 *   1. Launchpad V1 tokens never get V2 swaps: a graduated V1 token answers 409 token_graduated, even when a pool
 *      for it exists on the new factory, and its pool reports swapSupported: false.
 *   2. A denylisted pool (here a second V2 token) is hidden from /api/pairs and from prepare-tx.
 *   3. A token created on Launchpad V2 graduates, the pair is created and funded automatically at the final curve
 *      price with the LP locked in the vault, and it swaps both ways through the API-built transactions.
 *
 * Run with: bun run test:e2e        (needs foundry: anvil, forge and cast)
 */
import assert from 'node:assert/strict'
import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { parseEther } from 'viem'

const PORT = 8549
const RPC = `http://127.0.0.1:${PORT}`
const DEPLOYER_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'
const USER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'
const PLATFORM = '0xa0Ee7A142d267C1f36714E4a8F75612F20a79720'
const ONE = 10n ** 18n

function sh(cmd: string, args: string[], env: Record<string, string> = {}): string {
  const result = spawnSync(cmd, args, { encoding: 'utf8', env: { ...process.env, ...env }, cwd: process.cwd() })
  if (result.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed:\n${result.stdout}\n${result.stderr}`)
  return result.stdout.trim()
}

const cast = (...args: string[]) => sh('cast', [...args, '--rpc-url', RPC])
const call = (to: string, signature: string, ...args: string[]) => cast('call', to, signature, ...args).split(' ')[0] ?? ''

async function rpc(method: string, params: unknown[]): Promise<unknown> {
  const response = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  const json = (await response.json()) as { result?: unknown; error?: { message: string } }
  if (json.error) throw new Error(`${method}: ${json.error.message}`)
  return json.result
}

interface Tx {
  from?: string
  to: string
  data: string
  value: string
  gas?: string
}

/** Sends an unsigned transaction returned by the API from an unlocked anvil account and requires success. */
async function send(tx: Tx, from: string): Promise<void> {
  const hash = (await rpc('eth_sendTransaction', [{ ...tx, from, gas: tx.gas ?? '0x7a1200' }])) as string
  let receipt: { status: string } | null = null
  for (let attempt = 0; attempt < 40 && !receipt; attempt++) {
    receipt = (await rpc('eth_getTransactionReceipt', [hash])) as { status: string } | null
    if (!receipt) await new Promise((resolve) => setTimeout(resolve, 250))
  }
  assert.equal(receipt?.status, '0x1', `transaction ${hash} failed or was not mined`)
}

function deploy(contract: string, ...constructorArgs: string[]): string {
  const args = ['create', contract, '--rpc-url', RPC, '--private-key', DEPLOYER_KEY, '--broadcast', '--json']
  if (constructorArgs.length > 0) args.push('--constructor-args', ...constructorArgs)
  const out = JSON.parse(sh('forge', args)) as { deployedTo: string }
  return out.deployedTo
}

function script(path: string, env: Record<string, string>): string {
  return sh('forge', ['script', path, '--rpc-url', RPC, '--broadcast', '--legacy'], { PRIVATE_KEY: DEPLOYER_KEY, ALLOW_ANY_CHAIN: 'true', ...env })
}

function envLine(output: string, name: string): string {
  const match = new RegExp(`${name}=(0x[0-9a-fA-F]{40})`).exec(output)
  if (!match?.[1]) throw new Error(`${name} not found in script output`)
  return match[1]
}

interface PairEntry {
  swapSupported: boolean
  swapBlockedReason: string | null
  launch: { symbol: string } | null
}

/** The parts of the API responses these checks read. */
interface ApiJson {
  error?: string
  route?: string
  tx: Tx
  details: { launchpadVersion: number; expectedTokensOut: string }
  simulation: { ok: boolean }
  requires: Array<{ tx: Tx }>
  pairs: PairEntry[]
  v2Total: number
  tokens: Array<{ launchpadVersion: number }>
}

type Handler = (req: unknown, res: unknown) => Promise<void>
async function invoke(handler: Handler, body?: unknown, query: Record<string, string> = {}): Promise<{ status: number; json: ApiJson }> {
  const out = { status: 200, body: '' }
  const res = {
    status(code: number) { out.status = code; return res },
    setHeader() {},
    send(value: string) { out.body = value },
    end(value?: string) { out.body = value ?? '' },
  }
  await handler({ method: body === undefined ? 'GET' : 'POST', query, body, headers: {}, socket: { remoteAddress: '203.0.113.7' } }, res)
  return { status: out.status, json: JSON.parse(out.body) as ApiJson }
}

let anvil: ChildProcess | undefined
function cleanup(): void {
  anvil?.kill('SIGKILL')
}
process.on('exit', cleanup)

async function main(): Promise<void> {
  anvil = spawn('anvil', ['--port', String(PORT), '--chain-id', '19480', '--silent'], { stdio: 'ignore' })
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      if (cast('chain-id') === '19480') break
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }

  console.log('Deploying a local copy of the stack (mock WQMS, DEX V2, Launchpad V1, Launchpad V2 + vault)...')
  const wqms = deploy('contracts/test-helpers/DexMocks.sol:MockWETH9')
  const dex = script('contracts/script/DeployDexV2.s.sol:DeployDexV2', { WQMS_ADDRESS: wqms })
  const router = envLine(dex, 'NEXT_PUBLIC_DEX_ROUTER_V2_ADDRESS')
  const factory = envLine(dex, 'NEXT_PUBLIC_DEX_FACTORY_V2_ADDRESS')
  // V1 is bound to the router it was deployed with; here that is the new router, the worst case for the V1 rule.
  const launchpadV1 = deploy('contracts/QMSLaunchpad.sol:QMSLaunchpad', PLATFORM, router)
  const v2 = script('contracts/script/DeployLaunchpadV2.s.sol:DeployLaunchpadV2', {
    PLATFORM_FEE_RECIPIENT: PLATFORM,
    QWAP_ROUTER: router,
    FACTORY: factory,
    WQMS_ADDRESS: wqms,
  })
  const launchpadV2 = envLine(v2, 'NEXT_PUBLIC_LAUNCHPAD_V2_ADDRESS')
  const vault = envLine(v2, 'NEXT_PUBLIC_LP_VAULT_ADDRESS')
  for (const launchpad of [launchpadV1, launchpadV2]) {
    cast('send', launchpad, 'setLaunchParams(uint256,uint256)', String(ONE), String(ONE / 100n), '--private-key', DEPLOYER_KEY)
  }

  Object.assign(process.env, {
    QMS_RPC_URL: RPC,
    NEXT_PUBLIC_LAUNCHPAD_ADDRESS: launchpadV1,
    NEXT_PUBLIC_LAUNCHPAD_V2_ADDRESS: launchpadV2,
    NEXT_PUBLIC_QWAP_ROUTER_ADDRESS: router,
    NEXT_PUBLIC_QMS_FACTORY_V2_ADDRESS: '0x0000000000000000000000000000000000000001',
    NEXT_PUBLIC_DEX_ROUTER_V2_ADDRESS: router,
    NEXT_PUBLIC_DEX_FACTORY_V2_ADDRESS: factory,
    NEXT_PUBLIC_WQMS_ADDRESS: wqms,
  })
  const prepare = (await import('../api/agent/prepare-tx.ts')).default as Handler
  const pairsApi = (await import('../api/pairs.ts')).default as Handler
  const tokensApi = (await import('../api/tokens.ts')).default as Handler

  const create = async (symbol: string, launchpad?: 'v1' | 'v2') => {
    const response = await invoke(prepare, { action: 'createToken', name: `${symbol} token`, symbol, description: 'e2e', creator: USER, ...(launchpad ? { launchpad } : {}) })
    assert.equal(response.status, 200, JSON.stringify(response.json))
    await send(response.json.tx, USER)
    return response.json.details.launchpadVersion
  }
  const lastToken = (launchpad: string) => {
    const length = Number(call(launchpad, 'allTokensLength()(uint256)'))
    return call(launchpad, 'allTokens(uint256)(address)', String(length - 1))
  }
  const graduate = async (token: string) => {
    const response = await invoke(prepare, { action: 'buy', tokenAddress: token, amountQms: '2', account: USER })
    assert.equal(response.status, 200, JSON.stringify(response.json))
    assert.equal(response.json.simulation.ok, true, JSON.stringify(response.json.simulation))
    await send(response.json.tx, USER)
  }

  // --- create: V2 is the default, V1 only on request
  assert.equal(await create('GOOD'), 2)
  const good = lastToken(launchpadV2)
  assert.equal(await create('HIDDEN', 'v2'), 2)
  const hidden = lastToken(launchpadV2)
  assert.equal(await create('OLD', 'v1'), 1)
  const old = lastToken(launchpadV1)
  console.log('PASS createToken defaults to Launchpad V2 and honours launchpad:"v1"')

  // --- V2 creates no pair until it graduates (V1 pre-creates its own)
  const zero = '0x0000000000000000000000000000000000000000'
  assert.equal(call(factory, 'getPair(address,address)(address)', good, wqms), zero)
  assert.notEqual(call(factory, 'getPair(address,address)(address)', old, wqms), zero)
  console.log('PASS V2 token has no pair before graduation')

  process.env.DEX_DENYLIST = hidden
  for (const token of [good, hidden, old]) await graduate(token)
  const pair = call(factory, 'getPair(address,address)(address)', good, wqms)
  assert.notEqual(pair, zero)

  // --- flow 3: auto LP at the final curve price, locked in the vault
  assert.equal(call(launchpadV2, 'predictPair(address)(address)', good).toLowerCase(), pair.toLowerCase())
  const token0 = call(pair, 'token0()(address)').toLowerCase()
  const reserves = cast('call', pair, 'getReserves()(uint112,uint112,uint32)').split('\n').map((line) => BigInt(line.split(' ')[0] ?? '0'))
  const [qmsReserve, tokenReserve] = token0 === wqms.toLowerCase() ? [reserves[0] ?? 0n, reserves[1] ?? 0n] : [reserves[1] ?? 0n, reserves[0] ?? 0n]
  assert.equal(qmsReserve, ONE, 'pool holds exactly the 1 QMS target')
  assert.equal(tokenReserve, 200_000_000n * ONE, 'pool holds the 200M reserved tokens')
  const supply = BigInt(call(pair, 'totalSupply()(uint256)'))
  assert.equal(BigInt(call(pair, 'balanceOf(address)(uint256)', vault)), supply - 1000n, 'every LP token sits in the vault')
  console.log('PASS V2 graduation: pair created, 1 QMS + 200M tokens at the final price, LP locked in the vault')

  // --- flow 2: the pools of the other tokens (the token list is cached for 5 s)
  await new Promise((resolve) => setTimeout(resolve, 5500))
  const pairs = await invoke(pairsApi)
  const bySymbol = new Map<string | undefined, PairEntry>(pairs.json.pairs.map((entry) => [entry.launch?.symbol, entry]))
  assert.equal(bySymbol.get('GOOD')?.swapSupported, true, 'V2 graduate swappable')
  assert.equal(bySymbol.get('OLD')?.swapSupported, false, 'V1 token not swappable')
  assert.equal(bySymbol.get('OLD')?.swapBlockedReason, 'not_launchpad_v2')
  assert.equal(bySymbol.has('HIDDEN'), false, 'denylisted pool is hidden')
  assert.equal(pairs.json.v2Total, 2, 'v2Total counts visible pools only')
  console.log('PASS /api/pairs: GOOD swapSupported, OLD (V1) not supported, HIDDEN omitted')

  // --- flow 1: V1 stays 409, denylisted stays unavailable
  for (const action of [{ action: 'buy', amountQms: '0.1' }, { action: 'sell', tokenAmount: '10' }]) {
    const v1 = await invoke(prepare, { ...action, tokenAddress: old, account: USER, venue: 'dex' })
    assert.equal(v1.status, 409)
    assert.equal(v1.json.error, 'token_graduated')
    const denied = await invoke(prepare, { ...action, tokenAddress: hidden, account: USER })
    assert.equal(denied.status, 409)
    assert.equal(denied.json.error, 'dex_pool_unavailable')
  }
  console.log('PASS V1 token answers 409 token_graduated; denylisted token answers 409 dex_pool_unavailable')

  // --- flow 3: swap both ways with API-built transactions
  const balance = () => BigInt(call(good, 'balanceOf(address)(uint256)', USER))
  const before = balance()
  const buy = await invoke(prepare, { action: 'buy', tokenAddress: good, amountQms: '0.1', account: USER })
  assert.equal(buy.status, 200, JSON.stringify(buy.json))
  assert.equal(buy.json.route, 'dex')
  assert.equal(buy.json.simulation.ok, true)
  await send(buy.json.tx, USER)
  const received = balance() - before
  assert.ok(received > 0n)
  assert.equal(received, parseEther(buy.json.details.expectedTokensOut), 'received exactly the quoted amount')

  const sell = await invoke(prepare, { action: 'sell', tokenAddress: good, tokenAmount: '1000', account: USER })
  assert.equal(sell.status, 200, JSON.stringify(sell.json))
  assert.equal(sell.json.route, 'dex')
  assert.equal(sell.json.requires.length, 1, 'sell asks for an approval first')
  await send(sell.json.requires[0].tx, USER)
  const sellReady = await invoke(prepare, { action: 'sell', tokenAddress: good, tokenAmount: '1000', account: USER })
  assert.equal(sellReady.json.simulation.ok, true)
  const qmsBefore = BigInt(cast('balance', USER))
  const tokensBefore = balance()
  await send(sellReady.json.tx, USER)
  assert.equal(tokensBefore - balance(), 1000n * ONE)
  assert.ok(BigInt(cast('balance', USER)) > qmsBefore - ONE / 100n, 'QMS came back from the pool')
  console.log('PASS V2 token swaps both ways through the API (buy, approve, sell)')

  const tokens = await invoke(tokensApi)
  assert.ok(tokens.json.tokens.some((entry) => entry.launchpadVersion === 2) && tokens.json.tokens.some((entry) => entry.launchpadVersion === 1))
  console.log('PASS /api/tokens lists both launchpads')
  console.log('\nAll DEX gating checks passed.')
}

main()
  .then(() => {
    cleanup()
    process.exit(0)
  })
  .catch((error: unknown) => {
    console.error(error)
    cleanup()
    process.exit(1)
  })
