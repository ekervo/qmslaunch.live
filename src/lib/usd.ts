import { ASSETS, EXT_WQMS, type AssetSymbol } from './qwap'
import { eligiblePools, qmsPerWhole, type Pool } from './qwapRouting'

/**
 * Estimated Testnet USD, derived only from the external QWAP pools: the QMS price is the USDC in the WQMS/USDC pool
 * per QMS, and every other asset is priced through its own WQMS pool. USDC is the unit of account, so one USDC is
 * one USD. Pools too shallow to be meaningful are ignored. Nothing is hardcoded: with no usable pool the price is
 * undefined and the interface shows N/A. This is a testnet spot estimate, never an oracle and not for lending.
 */
export interface UsdPrices {
  /** USD per QMS (and per WQMS). */
  qms: number | undefined
  /** USD per whole unit of each listed asset. */
  asset: Partial<Record<AssetSymbol | 'WQMS', number>>
  /** QMS per whole unit of each asset, read from the same pools (no USD needed). */
  qmsPer: Partial<Record<AssetSymbol | 'WQMS', number>>
}

export function computeUsdPrices(pools: Pool[]): UsdPrices {
  const usable = eligiblePools(pools)
  const qmsPer = qmsPerWhole(usable)
  const usdc = ASSETS.find((asset) => asset.symbol === 'USDC')?.address
  const qmsPerUsdc = usdc ? qmsPer.get(usdc.toLowerCase()) : undefined
  // WQMS/USDC pool: the USDC side defines USD, so USD per QMS is the inverse of QMS per USDC.
  const qms = qmsPerUsdc && qmsPerUsdc > 0n ? 1e18 / Number(qmsPerUsdc) : undefined
  const qmsPerAsset: UsdPrices['qmsPer'] = { QMS: 1, WQMS: 1 }
  for (const entry of ASSETS) {
    if (!entry.address) continue
    const perUnit = qmsPer.get(entry.address.toLowerCase())
    if (perUnit && perUnit > 0n) qmsPerAsset[entry.symbol] = Number(perUnit) / 1e18
  }
  if (qms === undefined) return { qms: undefined, asset: {}, qmsPer: qmsPerAsset }
  const asset: UsdPrices['asset'] = { QMS: qms, WQMS: qms, USDC: 1 }
  for (const entry of ASSETS) {
    const perUnit = qmsPerAsset[entry.symbol]
    if (entry.address && entry.symbol !== 'USDC' && perUnit !== undefined) asset[entry.symbol] = perUnit * qms
  }
  return { qms, asset, qmsPer: qmsPerAsset }
}

/** The WQMS node of the routes, exported for callers that need to recognise it. */
export const WQMS_NODE = EXT_WQMS
