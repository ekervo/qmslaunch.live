/**
 * Pairs and tokens hidden from the swap UI, DEX quotes and public API responses by default.
 *
 * This is an APPLICATION-LEVEL filter only. The pools stay on chain: anyone can still call the router or the
 * pair directly. Extra entries come from NEXT_PUBLIC_DEX_DENYLIST (comma-separated token or pair addresses).
 */
export const DEFAULT_DEX_DENYLIST: readonly string[] = [
  // QMSDOGE token and its QMSDOGE/WQMS pair on QMSFactoryV2 (initial liquidity: tx 0x1257a8e6...25bc7).
  '0x7b49a0F9BEddDD814213e047136B4b3750F3B2c4',
  '0xA209666Ae85FD2d600bD6aC91F713dD53Daf7488',
]
