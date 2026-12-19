import { useMemo, useState } from 'react'
import { ArrowRightLeft, ExternalLink, Loader2 } from 'lucide-react'
import type { Address } from 'viem'
import { StatusBadge, stageOf } from '@/components/StatusBadge'
import { QuantumBackground } from '@/components/QuantumBackground'
import { TokenAvatar } from '@/components/TokenAvatar'
import { SwapPanel } from '@/components/token/SwapPanel'
import { useTokenMetadata } from '@/hooks/useTokenMetadata'
import { useTokenInfo, useTokenList, type TokenInfo } from '@/hooks/useTokens'
import { PRIMARY_LAUNCHPAD, explorerAddress } from '@/lib/chain'
import { formatPrice, shortAddress } from '@/lib/format'
import { Link, navigate } from '@/lib/router'

type Filter = 'graduated' | 'all'

function TokenButton({ info, active }: { info: TokenInfo; active: boolean }) {
  const { data: metadata } = useTokenMetadata(info)
  const price = info.virtualTokens === 0n ? 0n : (info.virtualQms * 10n ** 18n) / info.virtualTokens
  return (
    <button
      onClick={() => navigate(`/qwap/${info.token}`)}
      aria-pressed={active}
      className="flex min-h-14 w-full items-center gap-3 rounded-2xl p-2.5 text-left transition-colors"
      style={{
        background: active ? 'var(--accent-soft)' : 'transparent',
        border: `1px solid ${active ? 'var(--accent)' : 'transparent'}`,
      }}
    >
      <TokenAvatar address={info.token} symbol={info.symbol} image={metadata?.image} size={40} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-semibold">{info.name}</span>
          <span className="mono text-xs" style={{ color: 'var(--accent-hover)' }}>${info.symbol}</span>
        </div>
        <div className="mt-0.5 text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>
          {info.graduated ? 'QWAP pool' : 'Bonding curve'} · {formatPrice(price)} QMS
        </div>
      </div>
    </button>
  )
}

/** Swap page for the tokens launched here. Graduated tokens trade on QWAP, live ones on their curve. */
export function QwapPage({ selected }: { selected: Address | undefined }) {
  const { data: list, isLoading } = useTokenList()
  const [filter, setFilter] = useState<Filter>('graduated')
  const tokens = useMemo(() => list?.tokens ?? [], [list])
  const graduatedCount = tokens.filter((token) => token.graduated).length
  const visible = useMemo(() => (filter === 'graduated' ? tokens.filter((token) => token.graduated) : tokens), [tokens, filter])

  const chosenAddress = selected ?? visible[0]?.token ?? tokens[0]?.token
  const { data: chosen } = useTokenInfo(chosenAddress)
  const { data: metadata } = useTokenMetadata(chosen)

  return (
    <main className="relative isolate mx-auto max-w-7xl px-4 pb-24 pt-10">
      <QuantumBackground />
      <div className="mb-8 max-w-2xl">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold" style={{ background: 'var(--accent-soft)', color: 'var(--accent-hover)' }}>
          <ArrowRightLeft className="size-3.5" /> QWAP
        </div>
        <h1 className="display text-4xl font-bold sm:text-5xl">Swap launched tokens</h1>
        <p className="mt-2 text-pretty" style={{ color: 'var(--muted)' }}>
          Every token created on QMS PAD, in one place. Graduated tokens trade through their QWAP pool and live tokens trade on their bonding curve.{' '}
          <Link to="/docs/trade-on-qwap" className="underline underline-offset-2" style={{ color: 'var(--accent-hover)' }}>How it works</Link>
        </p>
      </div>

      {!PRIMARY_LAUNCHPAD ? (
        <div className="glass-card rounded-3xl p-8 text-sm text-pretty" style={{ color: 'var(--muted)' }}>
          The launchpad contract is not configured yet, so there are no tokens to swap. See <Link to="/docs/network-and-addresses" className="underline">Network and addresses</Link>.
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
          <section className="glass-card h-fit rounded-3xl p-4" aria-label="Tokens">
            <div role="group" aria-label="Filter tokens" className="mb-3 flex gap-1 rounded-xl p-1 glass-inner">
              {([['graduated', `Graduated (${graduatedCount})`], ['all', `All (${tokens.length})`]] as const).map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => setFilter(value)}
                  aria-pressed={filter === value}
                  className="min-h-10 flex-1 rounded-lg px-3 text-sm font-semibold"
                  style={{ background: filter === value ? 'var(--accent)' : 'transparent', color: filter === value ? 'var(--on-accent)' : 'var(--subtle)' }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="max-h-[560px] space-y-1 overflow-y-auto pr-1">
              {isLoading && (
                <div className="flex items-center justify-center gap-2 p-8 text-sm" style={{ color: 'var(--muted)' }}>
                  <Loader2 className="size-4 animate-spin" /> Loading tokens...
                </div>
              )}
              {!isLoading && visible.length === 0 && (
                <p className="p-6 text-center text-sm text-pretty" style={{ color: 'var(--subtle)' }}>
                  {filter === 'graduated' ? 'No token has graduated yet. Switch to All to trade tokens on their curve.' : 'No tokens yet.'}
                </p>
              )}
              {visible.map((info) => (
                <TokenButton key={info.token} info={info} active={info.token === chosenAddress} />
              ))}
            </div>
          </section>

          <section aria-label="Swap" className="min-w-0">
            {chosen ? (
              <div className="mx-auto max-w-lg space-y-4">
                <div className="glass-card flex items-center gap-3 rounded-3xl p-4">
                  <TokenAvatar address={chosen.token} symbol={chosen.symbol} image={metadata?.image} size={52} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="display truncate text-xl font-bold">{chosen.name}</span>
                      <span className="mono text-sm" style={{ color: 'var(--accent-hover)' }}>${chosen.symbol}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs" style={{ color: 'var(--subtle)' }}>
                      <StatusBadge stage={stageOf(chosen)} version={chosen.version} />
                      <Link to={`/token/${chosen.token}`} className="underline underline-offset-2">Chart and history</Link>
                      <a href={explorerAddress(chosen.token)} target="_blank" rel="noopener noreferrer" className="mono flex items-center gap-1 underline underline-offset-2">
                        {shortAddress(chosen.token)} <ExternalLink className="size-3" />
                      </a>
                    </div>
                  </div>
                </div>
                <SwapPanel key={chosen.token} info={chosen} />
              </div>
            ) : (
              <div className="glass-card rounded-3xl p-10 text-center text-sm" style={{ color: 'var(--subtle)' }}>
                {isLoading ? 'Loading...' : 'Pick a token to swap.'}
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  )
}
