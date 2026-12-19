import { zeroAddress, type Address } from 'viem'
import { DEX_FACTORY_V2_ADDRESS, DEX_ROUTER_V2_ADDRESS, WQMS_ADDRESS, dexFactoryAbi, dexRouterAbi, getClient, pairAbiLite } from './config.js'

/** What the API knows about the new UniswapV2-compatible DEX (QMSRouterV2 + QMSFactoryV2). */
export interface DexV2Status {
  configured: boolean
  router: Address | null
  factory: Address | null
  wqms: Address
}

export interface DexPool {
  pair: Address
  /** Reserve of the wrapped QMS side, in wei. */
  qmsReserve: bigint
  /** Reserve of the token side, in wei. */
  tokenReserve: bigint
  hasLiquidity: boolean
}

let resolved: { at: number; status: DexV2Status } | undefined
const STATUS_TTL_MS = 60_000

/** Resolves router, factory and WQMS once a minute. The factory defaults to router.factory() when its env is unset. */
export async function dexStatus(): Promise<DexV2Status> {
  if (resolved && Date.now() - resolved.at < STATUS_TTL_MS) return resolved.status
  let factory: Address | null = DEX_FACTORY_V2_ADDRESS ?? null
  let wqms: Address = WQMS_ADDRESS
  if (DEX_ROUTER_V2_ADDRESS) {
    const client = getClient()
    const [routerFactory, routerWqms] = await Promise.all([
      client.readContract({ address: DEX_ROUTER_V2_ADDRESS, abi: dexRouterAbi, functionName: 'factory' }).catch(() => undefined),
      client.readContract({ address: DEX_ROUTER_V2_ADDRESS, abi: dexRouterAbi, functionName: 'WETH' }).catch(() => undefined),
    ])
    factory ??= routerFactory ?? null
    wqms = routerWqms ?? wqms
  }
  const status: DexV2Status = {
    configured: Boolean(DEX_ROUTER_V2_ADDRESS && factory),
    router: DEX_ROUTER_V2_ADDRESS ?? null,
    factory,
    wqms,
  }
  resolved = { at: Date.now(), status }
  return status
}

/** The token / WQMS pool on the new factory, or undefined when it does not exist. */
export async function readDexPool(token: Address): Promise<DexPool | undefined> {
  const status = await dexStatus()
  if (!status.configured || !status.factory) return undefined
  const client = getClient()
  const pair = await client.readContract({ address: status.factory, abi: dexFactoryAbi, functionName: 'getPair', args: [token, status.wqms] }).catch(() => zeroAddress)
  if (pair === zeroAddress) return undefined
  const [reserves, token0] = await Promise.all([
    client.readContract({ address: pair, abi: pairAbiLite, functionName: 'getReserves' }),
    client.readContract({ address: pair, abi: pairAbiLite, functionName: 'token0' }),
  ])
  const tokenIsZero = token0.toLowerCase() === token.toLowerCase()
  const tokenReserve = tokenIsZero ? reserves[0] : reserves[1]
  const qmsReserve = tokenIsZero ? reserves[1] : reserves[0]
  return { pair, qmsReserve, tokenReserve, hasLiquidity: tokenReserve > 0n && qmsReserve > 0n }
}
