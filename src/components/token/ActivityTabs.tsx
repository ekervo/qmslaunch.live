import { useMemo, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import type { HistoryData } from '@/hooks/useTokenHistory'
import type { TokenInfo } from '@/hooks/useTokens'
import { useNow } from '@/hooks/useNow'
import { DEAD_ADDRESS, LAUNCHPAD_ADDRESS, explorerAddress, explorerTx } from '@/lib/chain'
import { formatCompact, formatQms, formatSmall, formatTokens, shortAddress, timeAgo } from '@/lib/format'

const TOTAL_SUPPLY = 1_000_000_000n * 10n ** 18n
const PAGE = 25

interface ActivityTabsProps {
  info: TokenInfo
  history: HistoryData | undefined
  loading: boolean
  failed?: boolean
  onRetry?: () => void
}

export function ActivityTabs({ info, history, loading, failed, onRetry }: ActivityTabsProps) {
  const failure = (
    <span>
      Could not read history from the RPC.{' '}
      <button className="font-semibold underline" style={{ color: 'var(--accent-hover)' }} onClick={onRetry}>Retry</button>
    </span>
  )
  const [tab, setTab] = useState<'trades' | 'holders'>('trades')
  const [visible, setVisible] = useState(PAGE)
  const now = useNow(15_000)

  const trades = useMemo(() => [...(history?.trades ?? [])].reverse(), [history])
  const holders = useMemo(() => {
    const label = (address: string) => {
      const lower = address.toLowerCase()
      if (lower === LAUNCHPAD_ADDRESS?.toLowerCase()) return 'Bonding curve'
      if (lower === info.pair.toLowerCase()) return 'QWAP pool'
      if (lower === DEAD_ADDRESS.toLowerCase()) return 'Burn address'
      if (lower === info.creator.toLowerCase()) return 'Creator'
      return undefined
    }
    return [...(history?.balances ?? [])]
      .filter(([, balance]) => balance > 0n)
      .sort((a, b) => (a[1] === b[1] ? 0 : a[1] > b[1] ? -1 : 1))
      .map(([address, balance]) => ({ address, balance, label: label(address) }))
  }, [history, info])

  const tabStyle = (active: boolean) => ({
    background: active ? 'rgb(var(--tint) / 0.14)' : 'transparent',
    color: active ? 'var(--ink)' : 'var(--subtle)',
  })

  return (
    <section className="glass-card rounded-3xl p-4 sm:p-5" aria-label="Trades and holders">
      <div role="tablist" className="mb-4 inline-flex gap-1 rounded-xl p-1 glass-inner">
        {(['trades', 'holders'] as const).map((value) => (
          <button key={value} role="tab" aria-selected={tab === value} onClick={() => setTab(value)} className="min-h-10 rounded-lg px-4 text-sm font-semibold capitalize" style={tabStyle(tab === value)}>
            {value}
          </button>
        ))}
      </div>

      {history?.partial && (
        <p className="px-4 pt-3 text-xs" style={{ color: 'var(--subtle)' }}>
          This token is older than the history window, so early trades and holder balances may be missing.
        </p>
      )}

      {tab === 'trades' ? (
        trades.length === 0 ? (
          <p className="p-6 text-center text-sm" style={{ color: 'var(--subtle)' }}>{loading ? 'Loading trade history...' : failed ? failure : 'No trades yet.'}</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="data-table w-full min-w-[640px] text-sm">
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)' }}>
                    <th className="px-2 py-2 text-left">Trader</th>
                    <th className="px-2 py-2 text-left">Type</th>
                    <th className="px-2 py-2 text-right">QMS</th>
                    <th className="px-2 py-2 text-right">{info.symbol}</th>
                    <th className="px-2 py-2 text-right">Price</th>
                    <th className="px-2 py-2 text-right">Age</th>
                    <th className="px-2 py-2 text-right">Tx</th>
                  </tr>
                </thead>
                <tbody>
                  {trades.slice(0, visible).map((trade) => (
                    <tr key={trade.id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td className="mono px-2 py-2.5 text-xs">{shortAddress(trade.trader)}</td>
                      <td className="px-2 py-2.5">
                        <span className="font-semibold" style={{ color: trade.isBuy ? 'var(--success)' : 'var(--danger)' }}>{trade.isBuy ? 'Buy' : 'Sell'}</span>
                        <span className="ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: 'rgb(var(--tint) / 0.1)', color: 'var(--subtle)' }}>
                          {trade.source === 'dex' ? 'DEX' : 'CURVE'}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{formatQms(trade.qms, 4)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{formatTokens(trade.tokens)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{formatSmall(Number(trade.price) / 1e18)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums" style={{ color: 'var(--subtle)' }}>{timeAgo(trade.time, now)}</td>
                      <td className="px-2 py-2.5 text-right">
                        <a href={explorerTx(trade.hash)} target="_blank" rel="noopener noreferrer" className="mono inline-flex items-center gap-1 text-xs underline underline-offset-2" aria-label="View transaction">
                          {trade.hash.slice(0, 6)}…{trade.hash.slice(-4)} <ExternalLink className="size-3" />
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {visible < trades.length && (
              <button onClick={() => setVisible((value) => value + PAGE)} className="mt-3 min-h-10 w-full rounded-xl text-sm font-semibold" style={{ background: 'rgb(var(--tint) / 0.07)' }}>
                Show more ({trades.length - visible} left)
              </button>
            )}
          </>
        )
      ) : holders.length === 0 ? (
        <p className="p-6 text-center text-sm" style={{ color: 'var(--subtle)' }}>{loading ? 'Loading holders...' : failed ? failure : 'No holders yet.'}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="data-table w-full min-w-[480px] text-sm">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                <th className="px-2 py-2 text-left">#</th>
                <th className="px-2 py-2 text-left">Holder</th>
                <th className="px-2 py-2 text-right">{info.symbol}</th>
                <th className="px-2 py-2 text-right">Supply</th>
              </tr>
            </thead>
            <tbody>
              {holders.slice(0, 50).map((holder, index) => (
                <tr key={holder.address} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td className="px-2 py-2.5 tabular-nums" style={{ color: 'var(--subtle)' }}>{index + 1}</td>
                  <td className="px-2 py-2.5">
                    <a href={explorerAddress(holder.address)} target="_blank" rel="noopener noreferrer" className="mono text-xs underline underline-offset-2">{shortAddress(holder.address)}</a>
                    {holder.label && <span className="ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: 'var(--accent-soft)', color: 'var(--accent-hover)' }}>{holder.label}</span>}
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{formatTokens(holder.balance)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{formatCompact(Number((holder.balance * 10_000n) / TOTAL_SUPPLY) / 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
