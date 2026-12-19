import { useMemo } from 'react'
import type { HistoryData } from '@/hooks/useTokenHistory'
import type { TokenInfo } from '@/hooks/useTokens'
import { DEAD_ADDRESS, LAUNCHPAD_ADDRESSES } from '@/lib/chain'

const TOTAL_SUPPLY = 1_000_000_000n * 10n ** 18n

type Tone = 'good' | 'warn' | 'bad'
interface Signal {
  text: string
  tone: Tone
}

const toneColor: Record<Tone, string> = { good: 'var(--success)', warn: 'var(--warn)', bad: 'var(--danger)' }
const percent = (part: bigint, whole: bigint) => (whole === 0n ? 0 : Number((part * 10_000n) / whole) / 100)

interface TrustCardProps {
  info: TokenInfo
  history: HistoryData | undefined
  creatorTokenCount: number
}

/** Plain facts computed from the token's own transfers and trades. Not advice. */
export function TrustCard({ info, history, creatorTokenCount }: TrustCardProps) {
  const signals = useMemo<Signal[]>(() => {
    if (!history) return []
    const creator = info.creator.toLowerCase()
    const excluded = new Set([creator, info.pair.toLowerCase(), DEAD_ADDRESS.toLowerCase(), ...LAUNCHPAD_ADDRESSES.map((entry) => entry.toLowerCase())])
    const creatorBalance = history.balances.get(creator) ?? 0n
    const creatorPct = percent(creatorBalance, TOTAL_SUPPLY)

    let totalVolume = 0n
    let creatorVolume = 0n
    let bought = 0n
    let sold = 0n
    for (const trade of history.trades) {
      totalVolume += trade.qms
      if (trade.trader.toLowerCase() === creator) {
        creatorVolume += trade.qms
        if (trade.isBuy) bought += trade.tokens
        else sold += trade.tokens
      }
    }
    const volumePct = percent(creatorVolume, totalVolume)
    const soldPct = percent(sold, bought)

    let largest = 0n
    for (const [address, balance] of history.balances) {
      if (!excluded.has(address) && balance > largest) largest = balance
    }
    const largestPct = percent(largest, TOTAL_SUPPLY)

    return [
      { text: `Creator holds ${creatorPct.toFixed(2)}% of the supply`, tone: creatorPct >= 25 ? 'bad' : creatorPct >= 10 ? 'warn' : 'good' },
      { text: `Creator made ${volumePct.toFixed(2)}% of the trading volume`, tone: volumePct >= 30 ? 'bad' : volumePct >= 10 ? 'warn' : 'good' },
      { text: `Creator sold ${bought === 0n ? '0.00' : soldPct.toFixed(2)}% of the tokens they bought`, tone: bought > 0n && soldPct >= 50 ? 'warn' : 'good' },
      { text: `Largest other holder has ${largestPct.toFixed(2)}% of the supply`, tone: largestPct >= 30 ? 'bad' : largestPct >= 15 ? 'warn' : 'good' },
      {
        text: creatorTokenCount <= 1 ? "This is the creator's first token here" : `The creator has launched ${creatorTokenCount} tokens here`,
        tone: creatorTokenCount >= 4 ? 'warn' : 'good',
      },
    ]
  }, [history, info, creatorTokenCount])

  const cautions = signals.filter((signal) => signal.tone !== 'good').length
  return (
    <section className="glass-card rounded-3xl p-5" aria-labelledby="trust-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="trust-heading" className="display text-lg font-bold">Trust card</h2>
        {signals.length > 0 && (
          <span
            className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
            style={{ background: cautions > 0 ? 'rgba(241,194,125,0.16)' : 'rgba(0,229,176,0.14)', color: cautions > 0 ? 'var(--warn)' : 'var(--success)' }}
          >
            {cautions > 0 ? 'Some caution signals' : 'No caution signals'}
          </span>
        )}
      </div>
      {signals.length === 0 ? (
        <p className="mt-3 text-sm" style={{ color: 'var(--subtle)' }}>Calculating from onchain history...</p>
      ) : (
        <ul className="mt-4 space-y-2.5 text-sm">
          {signals.map((signal) => (
            <li key={signal.text} className="flex items-start gap-2.5">
              <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: toneColor[signal.tone] }} />
              <span style={{ color: 'var(--ink-2)' }}>{signal.text}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-xs text-pretty" style={{ color: 'var(--subtle)' }}>Computed from this token's transfers and trades. It is information, not advice.</p>
    </section>
  )
}
