import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { formatUnits } from 'viem'
import type { AssetBalances } from '@/hooks/useExtQwap'
import type { Asset } from '@/lib/qwap'
import { AssetIcon } from './AssetIcon'

const shortBalance = (value: bigint | undefined, decimals: number): string => {
  if (value === undefined) return '—'
  const number = Number(formatUnits(value, decimals))
  return number.toLocaleString('en-US', { maximumFractionDigits: number >= 1000 ? 1 : number >= 1 ? 3 : 6 })
}

interface AssetSelectProps {
  assets: Asset[]
  value: Asset
  balances: AssetBalances | undefined
  onChange: (asset: Asset) => void
  label: string
  disabled?: boolean
}

/** Dropdown with each asset's logo, symbol and wallet balance. */
export function AssetSelect({ assets, value, balances, onChange, label, disabled }: AssetSelectProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent) {
        if (event.key === 'Escape') setOpen(false)
      } else if (root.current && !root.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${label}: ${value.symbol}`}
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-10 items-center gap-2 rounded-full py-1 pl-1.5 pr-3 text-sm font-semibold disabled:opacity-60"
        style={{ background: 'rgb(var(--tint) / 0.08)', border: '1px solid var(--border)', color: 'var(--ink)' }}
      >
        <AssetIcon symbol={value.symbol} size={26} />
        {value.symbol}
        <ChevronDown className="size-4" style={{ color: 'var(--subtle)' }} aria-hidden="true" />
      </button>
      {open && (
        <ul
          id={id}
          role="listbox"
          aria-label={label}
          className="absolute right-0 z-30 mt-2 w-64 max-w-[80vw] overflow-hidden rounded-2xl p-1 shadow-xl"
          style={{ background: 'var(--panel)', border: '1px solid var(--border)' }}
        >
          {assets.map((asset) => (
            <li key={asset.symbol} role="option" aria-selected={asset.symbol === value.symbol}>
              <button
                type="button"
                onClick={() => {
                  onChange(asset)
                  setOpen(false)
                }}
                className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left"
                style={{ background: asset.symbol === value.symbol ? 'rgb(var(--tint) / 0.1)' : 'transparent' }}
              >
                <AssetIcon symbol={asset.symbol} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{asset.symbol}</span>
                  <span className="block truncate text-[11px]" style={{ color: 'var(--subtle)' }}>{asset.name}</span>
                </span>
                <span className="mono text-xs tabular-nums" style={{ color: 'var(--muted)' }}>{shortBalance(balances?.[asset.symbol], asset.decimals)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
