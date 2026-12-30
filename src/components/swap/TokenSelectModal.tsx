import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { formatUnits } from 'viem'
import { AssetIcon } from '@/components/trade/AssetIcon'
import { TokenAvatar } from '@/components/TokenAvatar'
import { stageOf } from '@/components/StatusBadge'
import type { TokenInfo } from '@/hooks/useTokens'
import { type Asset } from '@/lib/qwap'
import { shortAddress } from '@/lib/format'

export type Pick = { kind: 'asset'; asset: Asset } | { kind: 'token'; info: TokenInfo }

interface Props {
  open: boolean
  onClose: () => void
  onPick: (pick: Pick) => void
  tokens: TokenInfo[]
  assets: Asset[]
  images: Map<string, string | undefined>
  /** Wallet balances: assets by symbol, launchpad tokens by lowercase address. */
  balances: Map<string, bigint>
  /** Estimated USD per whole unit, by the same keys. Missing means N/A. */
  usd: Map<string, number | undefined>
  currentKey: string
}

const amountText = (value: bigint, decimals: number) =>
  Number(formatUnits(value, decimals)).toLocaleString('en-US', { maximumFractionDigits: decimals >= 18 ? 5 : 6 })

function stageNote(info: TokenInfo): string | undefined {
  const stage = stageOf(info)
  if (stage === 'curve') return 'Bonding curve'
  if (stage === 'pending') return 'Graduating'
  return info.version === 2 ? 'QWAP pool' : 'Graduated (V1)'
}

/** "Select token": search by name, ticker or address across the QWAP assets and every launchpad token. */
export function TokenSelectModal({ open, onClose, onPick, tokens, assets, images, balances, usd, currentKey }: Props) {
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    inputRef.current?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const needle = query.trim().toLowerCase()
  const shownAssets = useMemo(
    () => assets.filter((asset) => !needle || asset.symbol.toLowerCase().includes(needle) || asset.name.toLowerCase().includes(needle) || asset.address?.toLowerCase().includes(needle)),
    [assets, needle],
  )
  const shownTokens = useMemo(
    () => tokens.filter((info) => !needle || info.symbol.toLowerCase().includes(needle) || info.name.toLowerCase().includes(needle) || info.token.toLowerCase().includes(needle)),
    [tokens, needle],
  )

  if (!open) return null

  const money = (value: number | undefined) =>
    value === undefined ? 'N/A' : value < 0.01 && value > 0 ? '<$0.01' : `$${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}`

  const row = (key: string, logo: React.ReactNode, title: string, subtitle: string, balance: bigint, decimals: number, perUnit: number | undefined, onSelect: () => void) => (
    <button
      key={key}
      type="button"
      onClick={onSelect}
      aria-current={key === currentKey}
      className="flex min-h-16 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors"
      style={{ background: key === currentKey ? 'var(--accent-soft)' : 'var(--surface)', border: `1px solid ${key === currentKey ? 'var(--accent)' : 'var(--border)'}` }}
    >
      {logo}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-semibold">{title}</span>
        <span className="mono block truncate text-xs" style={{ color: 'var(--subtle)' }}>{subtitle}</span>
      </span>
      <span className="text-right">
        <span className="mono block text-base tabular-nums">{amountText(balance, decimals)}</span>
        <span className="mono block text-xs" style={{ color: 'var(--subtle)' }}>
          {perUnit === undefined ? 'N/A' : money(Number(formatUnits(balance, decimals)) * perUnit)}
        </span>
      </span>
    </button>
  )

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Select token">
      <button className="absolute inset-0 bg-black/60" onClick={onClose} aria-label="Close" tabIndex={-1} />
      <div className="relative flex max-h-[85dvh] w-full max-w-md flex-col rounded-3xl p-5" style={{ background: 'var(--panel)', border: '1px solid var(--border)' }}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="display text-xl">Select token</h2>
          <button onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-full" style={{ color: 'var(--muted)' }}>
            <X className="size-5" />
          </button>
        </div>
        <label className="flex min-h-12 items-center gap-2 rounded-2xl px-3" style={{ border: '1px solid var(--accent)', background: 'var(--surface)' }}>
          <Search className="size-4 shrink-0" aria-hidden="true" style={{ color: 'var(--muted)' }} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name, ticker, or address"
            aria-label="Search token"
            className="w-full bg-transparent py-2 text-sm outline-none"
          />
        </label>

        <div className="mt-4 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
          {shownAssets.length > 0 && <p className="label-caps pb-1 pt-2">Listed tokens</p>}
          {shownAssets.map((asset) =>
            row(asset.symbol, <AssetIcon symbol={asset.symbol} size={36} />, asset.symbol, asset.address ? `${asset.symbol} · ${shortAddress(asset.address)}` : asset.name, balances.get(asset.symbol) ?? 0n, asset.decimals, usd.get(asset.symbol), () => onPick({ kind: 'asset', asset })),
          )}
          {shownTokens.length > 0 && <p className="label-caps pb-1 pt-4">Launchpad tokens</p>}
          {shownTokens.map((info) => {
            const key = info.token.toLowerCase()
            return row(
              key,
              <TokenAvatar address={info.token} symbol={info.symbol} image={images.get(key)} size={36} />,
              info.symbol,
              `${info.name} · ${stageNote(info)}`,
              balances.get(key) ?? 0n,
              18,
              usd.get(key),
              () => onPick({ kind: 'token', info }),
            )
          })}
          {shownAssets.length === 0 && shownTokens.length === 0 && (
            <p className="py-10 text-center text-sm" style={{ color: 'var(--muted)' }}>No token matches your search.</p>
          )}
        </div>
      </div>
    </div>
  )
}

