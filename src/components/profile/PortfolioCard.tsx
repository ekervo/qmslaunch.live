import { formatEther, formatUnits } from 'viem'
import { ArrowLeftRight } from 'lucide-react'
import { AssetIcon } from '@/components/trade/AssetIcon'
import { TokenAvatar } from '@/components/TokenAvatar'
import { CurrencyToggle } from '@/components/CurrencyToggle'
import { useAssetBalances } from '@/hooks/useExtQwap'
import { useMoney } from '@/hooks/useMoney'
import { useTokensMetadata } from '@/hooks/useTokenMetadata'
import type { Holding } from '@/hooks/useMyActivity'
import { ASSETS, type AssetSymbol } from '@/lib/qwap'
import { Link } from '@/lib/router'

const WQMS_ROW = { symbol: 'WQMS' as const, name: 'Wrapped QMS (QWAP)', decimals: 18 }

const amountText = (value: bigint, decimals: number) =>
  Number(formatUnits(value, decimals)).toLocaleString('en-US', { maximumFractionDigits: decimals >= 18 ? 4 : 6 })

/**
 * Everything the wallet holds: native QMS, WQMS, USDC, USDT, WETH, WBTC and the launchpad tokens, each valued in
 * Estimated Testnet USD (or QMS) from the QWAP pools, with a Swap shortcut. Reads refresh on their own and again
 * after every trade made in the app.
 */
export function PortfolioCard({ holdings, valueOfToken }: { holdings: Holding[]; valueOfToken: (holding: Holding) => bigint }) {
  const { data: balances, isLoading } = useAssetBalances()
  const money = useMoney()
  const metadata = useTokensMetadata(holdings.map((holding) => holding.info))
  const qmsPer = money.prices?.qmsPer

  const assetRows = [...ASSETS.map((asset) => ({ symbol: asset.symbol as AssetSymbol | 'WQMS', name: asset.name, decimals: asset.decimals })), WQMS_ROW].map((row) => {
    const balance = balances?.[row.symbol] ?? 0n
    const perUnit = qmsPer?.[row.symbol]
    const qmsValue = perUnit === undefined ? undefined : Number(formatUnits(balance, row.decimals)) * perUnit
    return { ...row, balance, qmsValue }
  })
  const tokenRows = holdings.map((holding) => ({ holding, qmsValue: Number(formatEther(valueOfToken(holding))) }))

  const known = [...assetRows.map((row) => row.qmsValue), ...tokenRows.map((row) => row.qmsValue)]
  const complete = money.usdAvailable && known.every((value) => value !== undefined)
  const totalQms = known.reduce<number>((sum, value) => sum + (value ?? 0), 0)

  return (
    <section className="glass-card mt-3 rounded-3xl p-5" aria-label="Portfolio">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="display text-xl">Portfolio</h2>
          <p className="label-caps mt-3">Total portfolio value</p>
          <p className="display text-3xl font-bold tabular-nums" aria-live="polite">
            {money.usdAvailable ? money.qms(totalQms, 'exact') : 'N/A'}
          </p>
          <p className="mt-1 text-xs" style={{ color: 'var(--subtle)' }}>
            {complete ? 'Estimated from QWAP pool prices and launchpad curve prices.' : 'Some prices are unavailable, so this total only counts assets that have one.'}
          </p>
        </div>
        <CurrencyToggle />
      </div>

      <div className="mt-4 overflow-x-auto rounded-2xl glass-inner">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="label-caps text-left">
              <th className="px-4 py-3 font-semibold">Asset</th>
              <th className="px-3 py-3 text-right font-semibold">Balance</th>
              <th className="px-3 py-3 text-right font-semibold">Value</th>
              <th className="px-3 py-3 text-right font-semibold"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {assetRows.map((row) => (
              <tr key={row.symbol}>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <AssetIcon symbol={row.symbol} />
                    <div>
                      <div className="font-semibold">{row.symbol}</div>
                      <div className="text-[11px]" style={{ color: 'var(--subtle)' }}>{row.name}</div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{isLoading ? '...' : amountText(row.balance, row.decimals)}</td>
                <td className="px-3 py-3 text-right tabular-nums">{row.qmsValue === undefined ? 'N/A' : money.qms(row.qmsValue, 'exact')}</td>
                <td className="px-3 py-3 text-right">
                  {row.symbol !== 'WQMS' && (
                    <Link
                      to={row.symbol === 'QMS' ? '/qwap' : `/qwap?asset=${row.symbol}`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold"
                      style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                    >
                      <ArrowLeftRight className="size-3.5" aria-hidden="true" /> Swap
                    </Link>
                  )}
                </td>
              </tr>
            ))}
            {tokenRows.map(({ holding, qmsValue }) => (
              <tr key={holding.info.token}>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <TokenAvatar address={holding.info.token} symbol={holding.info.symbol} image={metadata.get(holding.info.token.toLowerCase())?.image} size={28} />
                    <div>
                      <div className="font-semibold">{holding.info.symbol}</div>
                      <div className="text-[11px]" style={{ color: 'var(--subtle)' }}>{holding.info.name} · launchpad V{holding.info.version}</div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{amountText(holding.balance, 18)}</td>
                <td className="px-3 py-3 text-right tabular-nums">{money.qms(qmsValue, 'exact')}</td>
                <td className="px-3 py-3 text-right">
                  <Link to={`/qwap/${holding.info.token}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold" style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}>
                    <ArrowLeftRight className="size-3.5" aria-hidden="true" /> Swap
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
