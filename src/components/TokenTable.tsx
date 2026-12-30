import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Loader2, Rocket } from 'lucide-react'
import type { Address } from 'viem'
import { useTokenList } from '@/hooks/useTokens'
import { useTradeStats } from '@/hooks/useTradeStats'
import { useNow } from '@/hooks/useNow'
import { useTokensMetadata } from '@/hooks/useTokenMetadata'
import { PRIMARY_LAUNCHPAD } from '@/lib/chain'
import { buildRow, compare, type Row, type SortKey } from '@/lib/exploreRows'
import { formatEther } from 'viem'
import { CurrencyToggle } from '@/components/CurrencyToggle'
import { useMoney } from '@/hooks/useMoney'
import { timeAgo } from '@/lib/format'
import type { TokenMetadata } from '@/lib/metadata'
import { setQueryParam, useLocation } from '@/lib/router'
import { ExploreToolbar, type ExploreTab, type ViewMode } from './explore/ExploreToolbar'
import { TokenGridCard } from './explore/TokenGridCard'
import { TrendingCarousel } from './explore/TrendingCarousel'
import { useProfileNames } from '@/hooks/useProfileNames'
import { CreatorName } from './CreatorName'
import { Sparkline } from './Sparkline'
import { TokenAvatar } from './TokenAvatar'

const TAB_SORT: Record<ExploreTab, { key: SortKey; descending: boolean }> = {
  marketCap: { key: 'marketCap', descending: true },
  new: { key: 'age', descending: true },
  active: { key: 'volume', descending: true },
  near: { key: 'graduation', descending: true },
  graduated: { key: 'marketCap', descending: true },
}

const hasLinks = (metadata: TokenMetadata | undefined) => Boolean(metadata && (metadata.x || metadata.telegram || metadata.website))

interface TokenTableProps {
  onOpen: (token: Address) => void
}

export function TokenTable({ onOpen }: TokenTableProps) {
  const { data, isLoading, isError, refetch } = useTokenList()
  const { data: stats } = useTradeStats()
  const now = useNow(5_000)
  const [tab, setTab] = useState<ExploreTab | undefined>('marketCap')
  const [sortKey, setSortKey] = useState<SortKey>('marketCap')
  const [descending, setDescending] = useState(true)
  const [withLinks, setWithLinks] = useState(false)
  const [view, setView] = useState<ViewMode>('list')
  const location = useLocation()
  const query = new URLSearchParams(location.search).get('q') ?? ''
  const metadata = useTokensMetadata(data?.tokens ?? [])
  const creatorNames = useProfileNames((data?.tokens ?? []).map((token) => token.creator))

  const allRows = useMemo(() => {
    const nowSec = Math.floor(now / 1000)
    return (data?.tokens ?? []).map((info) => buildRow(info, stats?.byToken.get(info.token.toLowerCase()), nowSec))
  }, [data, stats, now])

  const trending = useMemo(
    () => [...allRows].sort((a, b) => compare(b, a, 'volume') || compare(b, a, 'marketCap')).slice(0, 10),
    [allRows],
  )

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return allRows
      .filter((row) => (tab === 'near' ? row.stage !== 'graduated' : tab === 'graduated' ? row.stage === 'graduated' : true))
      .filter((row) => !withLinks || hasLinks(metadata.get(row.info.token.toLowerCase())))
      .filter(
        (row) =>
          needle === '' ||
          row.info.name.toLowerCase().includes(needle) ||
          row.info.symbol.toLowerCase().includes(needle) ||
          row.info.token.toLowerCase().includes(needle),
      )
      .sort((a, b) => (descending ? -1 : 1) * compare(a, b, sortKey))
  }, [allRows, tab, withLinks, metadata, query, descending, sortKey])

  if (!PRIMARY_LAUNCHPAD) return null

  const selectTab = (next: ExploreTab) => {
    setTab(next)
    setSortKey(TAB_SORT[next].key)
    setDescending(TAB_SORT[next].descending)
  }

  const toggleSort = (key: SortKey) => {
    setTab(undefined)
    if (key === sortKey) setDescending((value) => !value)
    else {
      setSortKey(key)
      setDescending(true)
    }
  }

  const header = (key: SortKey, label: string, align: 'left' | 'right' = 'right') => {
    const active = sortKey === key
    const Icon = !active ? ArrowUpDown : descending ? ArrowDown : ArrowUp
    return (
      <th scope="col" aria-sort={active ? (descending ? 'descending' : 'ascending') : 'none'} className={`px-3 py-3 ${align === 'right' ? 'text-right' : 'text-left'}`}>
        <button
          onClick={() => toggleSort(key)}
          className={`inline-flex min-h-8 items-center gap-1 uppercase tracking-[0.08em] ${active ? '' : 'opacity-80'}`}
          style={{ color: active ? 'var(--ink)' : undefined }}
        >
          {label} <Icon className="size-3" />
        </button>
      </th>
    )
  }

  return (
    <section aria-labelledby="launches-table">
      <TrendingCarousel rows={trending} metadata={metadata} onOpen={onOpen} />

      <div className="mb-3 flex justify-end">
        <CurrencyToggle />
      </div>

      <ExploreToolbar
        tab={tab}
        onTab={selectTab}
        withLinks={withLinks}
        onWithLinks={setWithLinks}
        query={query}
        onQuery={(value) => setQueryParam('q', value === '' ? undefined : value)}
        view={view}
        onView={setView}
      />

      <h2 id="launches-table" className="sr-only">All launches</h2>
      {isLoading ? (
        <div className="glass-card flex items-center justify-center gap-2 rounded-3xl p-12 text-sm" style={{ color: 'var(--muted)' }}>
          <Loader2 className="size-4 animate-spin" /> Reading tokens from QMS Testnet 2...
        </div>
      ) : isError ? (
        <div className="glass-card rounded-3xl p-8 text-sm" style={{ color: 'var(--muted)' }}>
          Could not load tokens from the RPC.{' '}
          <button className="font-semibold underline" style={{ color: 'var(--accent-hover)' }} onClick={() => void refetch()}>
            Retry
          </button>
        </div>
      ) : data && data.tokens.length === 0 ? (
        <div className="glass-card flex flex-col items-center gap-2 rounded-3xl p-12 text-center">
          <Rocket className="size-6" style={{ color: 'var(--accent-text)' }} />
          <div className="display text-lg">No launches yet</div>
          <p className="max-w-xs text-sm text-pretty" style={{ color: 'var(--muted)' }}>Be the first. Launch a token and it appears here.</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="glass-card rounded-3xl p-12 text-center text-sm" style={{ color: 'var(--muted)' }}>No launches match these filters.</div>
      ) : view === 'grid' ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {rows.map((row) => (
            <TokenGridCard key={row.info.token} row={row} metadata={metadata.get(row.info.token.toLowerCase())} nowMs={now} onOpen={onOpen} />
          ))}
        </div>
      ) : (
        <div className="glass-card overflow-hidden rounded-3xl">
          <div className="overflow-x-auto">
            <table className="data-table w-full min-w-[960px] border-collapse text-sm">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)' }}>
                  <th scope="col" className="px-4 py-3 text-left">Token</th>
                  <th scope="col" className="px-3 py-3 text-left">Creator</th>
                  {header('age', 'Age')}
                  {header('graduation', 'Graduation', 'left')}
                  <th scope="col" className="px-3 py-3 text-right">Graph</th>
                  {header('marketCap', 'Market cap')}
                  {header('volume', 'Volume 24h')}
                  {header('trades', 'Trades 24h')}
                  {header('change', '24h')}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <TokenRow key={row.info.token} row={row} metadata={metadata.get(row.info.token.toLowerCase())} creatorName={creatorNames.get(row.info.creator.toLowerCase())} nowMs={now} onOpen={onOpen} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <p className="mt-3 text-xs text-pretty" style={{ color: 'var(--subtle)' }}>
        Market cap is the curve price times the 1B supply (a graduated token shows its price at graduation). Trending ranks
        by 24h volume, then market cap. Volume, trades, graph and 24h change come from onchain Trade events over the last{' '}
        {stats ? `${(stats.headBlock - stats.fromBlock).toString()} blocks` : 'few thousand blocks'}, about 24 hours at
        the 10s target block time. "Has links" shows tokens whose creator added a website, X or Telegram link.
      </p>
    </section>
  )
}

interface TokenRowProps {
  row: Row
  metadata: TokenMetadata | undefined
  creatorName: string | undefined
  nowMs: number
  onOpen: (token: Address) => void
}

function TokenRow({ row, metadata, creatorName, nowMs, onOpen }: TokenRowProps) {
  const money = useMoney()
  const { info, stage } = row
  const changeColor = row.change > 0 ? 'var(--success)' : row.change < 0 ? 'var(--danger)' : 'var(--subtle)'
  return (
    <tr className="cursor-pointer" style={{ borderBottom: '1px solid var(--border)' }} onClick={() => onOpen(info.token)}>
      <td className="px-4 py-3">
        <button
          onClick={(event) => {
            event.stopPropagation()
            onOpen(info.token)
          }}
          className="flex items-center gap-3 text-left"
          aria-label={`Open ${info.name}`}
        >
          <TokenAvatar address={info.token} symbol={info.symbol} image={metadata?.image} size={40} />
          <div className="min-w-0">
            <div className="max-w-[170px] truncate font-semibold">{info.name}</div>
            <div className="mono text-xs" style={{ color: 'var(--subtle)' }}>{info.symbol}</div>
          </div>
        </button>
      </td>
      <td className="px-3 py-3">
        <CreatorName address={info.creator} name={creatorName} className="text-xs" />
      </td>
      <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--muted)' }}>{timeAgo(Number(info.createdAt), nowMs)}</td>
      <td className="px-3 py-3">
        {stage === 'graduated' ? (
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
            style={{ background: 'rgba(141,216,159,0.14)', color: 'var(--success)', boxShadow: 'inset 0 0 0 1px currentColor' }}
          >
            <span className="size-1.5 rounded-full" style={{ background: 'currentColor' }} /> Graduated
          </span>
        ) : (
          <div className="w-32">
            <div className="mb-1 text-xs font-semibold tabular-nums">{(row.graduation * 100).toFixed(1)}%</div>
            <div className="h-1.5 overflow-hidden rounded-full" style={{ background: 'rgb(var(--tint) / 0.1)' }}>
              <div className="h-full origin-left rounded-full" style={{ width: '100%', transform: `scaleX(${row.graduation})`, background: 'var(--accent)' }} />
            </div>
          </div>
        )}
      </td>
      <td className="px-3 py-3 text-right">
        <Sparkline values={row.values} label={`${info.symbol} price, last 24 hours`} />
      </td>
      <td className="px-3 py-3 text-right tabular-nums">
        <div className="font-semibold">{money.wei(row.marketCap, 2)}</div>
        <div className="text-xs" style={{ color: 'var(--subtle)' }}>{money.qms(Number(formatEther(row.price)), 'small')} / token</div>
      </td>
      <td className="px-3 py-3 text-right tabular-nums">{money.wei(row.volume, 3)}</td>
      <td className="px-3 py-3 text-right tabular-nums">{row.trades}</td>
      <td className="px-3 py-3 text-right font-semibold tabular-nums" style={{ color: changeColor }}>
        {row.change > 0 ? '▲ +' : row.change < 0 ? '▼ ' : ''}
        {Math.abs(row.change) < 0.005 ? '0%' : `${row.change.toFixed(2)}%`}
      </td>
    </tr>
  )
}
