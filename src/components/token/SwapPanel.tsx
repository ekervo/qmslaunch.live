import { useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import type { TokenInfo } from '@/hooks/useTokens'
import { BuyForm } from '@/components/BuyForm'
import { SellForm } from '@/components/SellForm'
import { GraduationPanel } from '@/components/GraduationPanel'
import { SlippageControl } from '@/components/SlippageControl'
import { stageOf } from '@/components/StatusBadge'
import { DexSwap } from './DexSwap'

/** Swap box: curve buy/sell before graduation, QWAP router swap after. */
export function SwapPanel({ info }: { info: TokenInfo }) {
  const [tab, setTab] = useState<'buy' | 'sell'>('buy')
  const [slippageBps, setSlippageBps] = useState(200)
  const [showSlippage, setShowSlippage] = useState(false)
  const stage = stageOf(info)

  return (
    <section className="glass-card rounded-3xl p-5" aria-label="Swap">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div role="tablist" className="inline-flex gap-1 rounded-xl p-1 glass-inner">
          {(['buy', 'sell'] as const).map((value) => (
            <button
              key={value}
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className="min-h-10 rounded-lg px-5 text-sm font-semibold capitalize"
              style={{ background: tab === value ? 'rgb(var(--tint) / 0.14)' : 'transparent', color: tab === value ? 'var(--ink)' : 'var(--subtle)' }}
            >
              {value}
            </button>
          ))}
        </div>
        <button
          onClick={() => setShowSlippage((value) => !value)}
          aria-expanded={showSlippage}
          className="flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium"
          style={{ color: 'var(--muted)' }}
        >
          <SlidersHorizontal className="size-4" /> Slippage {(slippageBps / 100).toFixed(slippageBps % 100 === 0 ? 0 : 2)}%
        </button>
      </div>

      {showSlippage && (
        <div className="mb-4">
          <SlippageControl bps={slippageBps} onChange={setSlippageBps} />
        </div>
      )}

      {stage === 'curve' && (tab === 'buy' ? <BuyForm info={info} slippageBps={slippageBps} /> : <SellForm info={info} slippageBps={slippageBps} />)}
      {stage === 'pending' && <GraduationPanel info={info} stage={stage} />}
      {stage === 'graduated' && (
        <div className="space-y-4">
          <DexSwap info={info} tab={tab} slippageBps={slippageBps} />
          <GraduationPanel info={info} stage={stage} />
        </div>
      )}
    </section>
  )
}
