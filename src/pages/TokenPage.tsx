import { useMemo } from 'react'
import { ArrowLeft, Loader2 } from 'lucide-react'
import type { Address } from 'viem'
import { ActivityTabs } from '@/components/token/ActivityTabs'
import { AboutCard } from '@/components/token/AboutCard'
import { CurvePanel } from '@/components/token/CurvePanel'
import { PriceChart } from '@/components/token/PriceChart'
import { StatCards } from '@/components/token/StatCards'
import { SwapPanel } from '@/components/token/SwapPanel'
import { TokenHeader } from '@/components/token/TokenHeader'
import { TrustCard } from '@/components/token/TrustCard'
import { QuantumBackground } from '@/components/QuantumBackground'
import { useDexPool } from '@/hooks/useDexPool'
import { useTokenHistory } from '@/hooks/useTokenHistory'
import { useTokenMetadata } from '@/hooks/useTokenMetadata'
import { useNow } from '@/hooks/useNow'
import { useLaunchParams, useTokenInfo, useTokenList } from '@/hooks/useTokens'
import { DEAD_ADDRESS, LAUNCHPAD_ADDRESSES } from '@/lib/chain'
import { priceToNumber, TOTAL_SUPPLY_TOKENS } from '@/lib/candles'
import { Link } from '@/lib/router'

const DAY = 86_400

export function TokenPage({ token }: { token: Address }) {
  const { data: info, isLoading, isError } = useTokenInfo(token)
  const { pool: dexPool } = useDexPool(info)
  const { data: history, isLoading: historyLoading, isError: historyFailed, refetch: refetchHistory } = useTokenHistory(info, dexPool?.pair)
  const { data: metadata, isLoading: metadataLoading } = useTokenMetadata(info)
  const { data: params } = useLaunchParams()
  const { data: list } = useTokenList()
  const now = useNow(30_000)

  const stats = useMemo(() => {
    if (!info) return undefined
    const trades = history?.trades ?? []
    const curvePrice = info.virtualTokens === 0n ? 0 : priceToNumber((info.virtualQms * 10n ** 18n) / info.virtualTokens)
    const lastTrade = trades[trades.length - 1]
    const price = info.graduated && lastTrade ? priceToNumber(lastTrade.price) : curvePrice
    const nowSec = Math.floor(now / 1000)
    const recent = trades.filter((trade) => trade.time >= nowSec - DAY)
    const initialPrice = priceToNumber((info.initVirtualQms * 10n ** 18n) / 1_066_666_666_666_666_666_666_666_667n)
    const baseline = Number(info.createdAt) >= nowSec - DAY ? initialPrice : recent.length > 0 ? priceToNumber(recent[0].price) : price
    const change24h = baseline > 0 && recent.length > 0 ? (price / baseline - 1) * 100 : 0
    const sum = (rows: typeof trades) => rows.reduce((total, trade) => total + Number(trade.qms) / 1e18, 0)
    let holders: number | undefined
    if (history) {
      const excluded = new Set([info.pair.toLowerCase(), DEAD_ADDRESS.toLowerCase(), ...LAUNCHPAD_ADDRESSES.map((entry) => entry.toLowerCase())])
      holders = [...history.balances].filter(([address, balance]) => balance > 0n && !excluded.has(address)).length
    }
    return { price, marketCap: price * TOTAL_SUPPLY_TOKENS, change24h, volume24h: sum(recent), volumeAll: sum(trades), holders, tradeCount: trades.length }
  }, [info, history, now])

  const creatorTokenCount = useMemo(
    () => (info ? (list?.tokens.filter((entry) => entry.creator.toLowerCase() === info.creator.toLowerCase()).length ?? 1) : 1),
    [list, info],
  )

  return (
    <main className="relative isolate mx-auto max-w-7xl px-4 pb-24 pt-8">
      <QuantumBackground />
      <Link to="/" className="mb-5 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--muted)' }}>
        <ArrowLeft className="size-4" /> All launches
      </Link>

      {isLoading && (
        <div className="flex items-center justify-center gap-2 p-24 text-sm" style={{ color: 'var(--muted)' }}>
          <Loader2 className="size-4 animate-spin" /> Loading token...
        </div>
      )}

      {!isLoading && (isError || !info || !stats) && (
        <div className="glass-card mx-auto max-w-md rounded-3xl p-8 text-center">
          <div className="display text-xl font-bold">Token not found</div>
          <p className="mt-2 text-sm text-pretty" style={{ color: 'var(--muted)' }}>This address is not a token launched on this launchpad.</p>
          <Link to="/" className="mt-4 inline-flex min-h-11 items-center rounded-xl px-5 text-sm font-semibold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
            Browse launches
          </Link>
        </div>
      )}

      {info && stats && (
        <div className="space-y-6">
          <TokenHeader info={info} image={metadata?.image} marketCap={stats.marketCap} price={stats.price} change24h={stats.change24h} />
          <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
            <div className="min-w-0 space-y-6">
              <PriceChart symbol={info.symbol} trades={history?.trades ?? []} loading={historyLoading} failed={historyFailed} onRetry={() => void refetchHistory()} />
              <StatCards
                price={stats.price}
                marketCap={stats.marketCap}
                change24h={stats.change24h}
                volume24h={stats.volume24h}
                volumeAll={stats.volumeAll}
                holders={stats.holders}
                trades={stats.tradeCount}
              />
              <CurvePanel info={info} creationFee={params?.creationFee} />
              <ActivityTabs info={info} history={history} loading={historyLoading} failed={historyFailed} onRetry={() => void refetchHistory()} />
            </div>
            <aside className="space-y-6 lg:sticky lg:top-24 lg:self-start">
              <SwapPanel info={info} />
              <AboutCard metadata={metadata} loading={metadataLoading} />
              <TrustCard info={info} history={history} creatorTokenCount={creatorTokenCount} />
            </aside>
          </div>
        </div>
      )}
    </main>
  )
}
