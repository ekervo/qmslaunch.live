import { useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import type { TokenInfo } from '@/hooks/useTokens'
import { BuyForm } from '@/components/BuyForm'
import { SellForm } from '@/components/SellForm'
import { GraduationPanel } from '@/components/GraduationPanel'
import { SlippageControl } from '@/components/SlippageControl'
import { stageOf } from '@/components/StatusBadge'
import { useDexPool } from '@/hooks/useDexPool'
import { DexSwap, DexSwapPending } from './DexSwap'
import { useAssetBalances, useAvailableAssets } from '@/hooks/useExtQwap'
import { ASSETS, getAsset, type AssetSymbol } from '@/lib/qwap'
import type { TradeTarget } from '@/lib/multiAsset'
import { AssetSelect } from '@/components/trade/AssetSelect'
import { MultiAssetTrade } from '@/components/trade/MultiAssetTrade'

/**
 * Swap box. While the curve is open it trades against the bonding curve. After graduation it swaps on the new
 * UniswapV2-compatible DEX, but only for tokens that graduated through Launchpad V2 and are not hidden. Graduated
 * Launchpad V1 tokens (and hidden pools) keep the disabled notice instead of a transaction that could not work.
 */
export function SwapPanel({ info }: { info: TokenInfo }) {
  const [tab, setTab] = useState<'buy' | 'sell'>('buy')
  const [slippageBps, setSlippageBps] = useState(200)
  const [showSlippage, setShowSlippage] = useState(false)
  const stage = stageOf(info)
  const { pool } = useDexPool(info)
  const dexReady = Boolean(pool?.hasLiquidity)
  const onDex = dexReady && stage === 'graduated'
  const showControls = stage === 'curve' || (stage === 'graduated' && dexReady)
  // Multi-asset trading: pay with or receive USDC, USDT, WETH or WBTC (QMS keeps the original flow).
  const assets = useAvailableAssets()
  const { data: balances } = useAssetBalances()
  // /qwap?asset=USDC (the Swap shortcut on Profile) opens the panel with that asset selected.
  const [assetSymbol, setAssetSymbol] = useState<AssetSymbol>(() => {
    const wanted = new URLSearchParams(window.location.search).get('asset')?.toUpperCase()
    return ASSETS.find((entry) => entry.symbol === wanted)?.symbol ?? 'QMS'
  })
  const asset = assets.find((entry) => entry.symbol === assetSymbol) ?? getAsset('QMS')
  const multi = asset.symbol !== 'QMS'
  const target: TradeTarget = onDex && pool ? { kind: 'dex', router: pool.router, wqms: pool.wqms } : { kind: 'curve' }

  return (
    <section className="glass-card rounded-3xl p-5" aria-label="Swap">
      {!showControls && <h2 className="display mb-4 text-lg">Swap</h2>}
      {showControls && (<>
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
      {assets.length > 1 && (
        <div className="mb-3 flex items-center justify-between gap-3">
          <span className="label-caps">{tab === 'buy' ? 'Pay with' : 'Receive as'}</span>
          <AssetSelect assets={assets} value={asset} balances={balances} onChange={(next) => setAssetSymbol(next.symbol)} label={tab === 'buy' ? 'Pay with' : 'Receive as'} />
        </div>
      )}
      </>)}

      {multi && showControls && (
        <MultiAssetTrade
          key={`${info.token}-${asset.symbol}-${tab}`}
          info={info}
          tab={tab}
          asset={asset}
          slippageBps={slippageBps}
          target={target}
          onResume={(session) => {
            setTab(session.direction)
            setAssetSymbol(session.asset)
          }}
        />
      )}
      {!multi && stage === 'curve' && !onDex && (tab === 'buy' ? <BuyForm info={info} slippageBps={slippageBps} /> : <SellForm info={info} slippageBps={slippageBps} />)}
      {!multi && onDex && pool && <DexSwap info={info} pool={pool} tab={tab} slippageBps={slippageBps} />}
      {stage === 'pending' && <GraduationPanel info={info} stage={stage} />}
      {stage === 'graduated' && (
        <div className="space-y-4">
          {!dexReady && <DexSwapPending info={info} pool={pool} />}
          <GraduationPanel info={info} stage={stage} />
        </div>
      )}
    </section>
  )
}
