import { useMemo } from 'react'
import { formatEther } from 'viem'
import { formatCompact, formatQms, formatSmall } from '@/lib/format'
import { usePreferences } from '@/lib/preferences'
import { computeUsdPrices, type UsdPrices } from '@/lib/usd'
import { useExtPools } from './useExtQwap'

/** Estimated Testnet USD prices from the external QWAP pools. `data` stays undefined until they are read. */
export function useUsdPrices(): { prices: UsdPrices | undefined; isLoading: boolean } {
  const { data: pools, isLoading } = useExtPools()
  const prices = useMemo(() => (pools ? computeUsdPrices(pools) : undefined), [pools])
  return { prices, isLoading }
}

const usdText = (value: number, kind: 'compact' | 'small' | 'exact'): string => {
  if (!Number.isFinite(value)) return 'N/A'
  if (kind === 'compact') return `$${formatCompact(value)}`
  if (kind === 'small' || value < 1) return `$${formatSmall(value)}`
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/**
 * Formats QMS amounts either as QMS or as Estimated Testnet USD, following the QMS/USD toggle. With USD selected and
 * no usable QWAP price every value reads "N/A": no price is ever invented.
 */
export function useMoney() {
  const { currency, setCurrency } = usePreferences()
  const { prices } = useUsdPrices()
  const qmsUsd = prices?.qms
  const isUsd = currency === 'USD'

  return useMemo(() => {
    const convert = (qms: number): number | undefined => (qmsUsd === undefined ? undefined : qms * qmsUsd)
    return {
      currency,
      setCurrency,
      isUsd,
      prices,
      qmsUsd,
      /** True when the USD estimate could be derived. */
      usdAvailable: qmsUsd !== undefined,
      /** A QMS amount in wei, as "12.3 QMS" or "$6.15". */
      wei: (wei: bigint, digits = 2): string => {
        if (!isUsd) return `${formatQms(wei, digits)} QMS`
        const usd = convert(Number(formatEther(wei)))
        return usd === undefined ? 'N/A' : usdText(usd, 'exact')
      },
      /** A QMS amount in QMS units (a plain number). `kind` picks the notation. */
      qms: (value: number, kind: 'compact' | 'small' | 'exact' = 'compact'): string => {
        if (!isUsd) {
          if (kind === 'exact') return `${value.toLocaleString('en-US', { maximumFractionDigits: 4 })} QMS`
          return `${kind === 'small' ? formatSmall(value) : formatCompact(value)} QMS`
        }
        const usd = convert(value)
        return usd === undefined ? 'N/A' : usdText(usd, kind)
      },
      /** USD value of a QMS amount in wei, or undefined when no price is available. */
      toUsd: (wei: bigint): number | undefined => convert(Number(formatEther(wei))),
      usd: (value: number | undefined): string => (value === undefined ? 'N/A' : usdText(value, 'exact')),
    }
  }, [currency, setCurrency, isUsd, prices, qmsUsd])
}
