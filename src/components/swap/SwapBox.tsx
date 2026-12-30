import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { AssetIcon } from '@/components/trade/AssetIcon'
import { TokenAvatar } from '@/components/TokenAvatar'
import type { Endpoint } from '@/lib/swapPlan'

/** Round logo of a swap side: the QWAP asset logo or the launchpad token's own image. */
export function EndpointLogo({ endpoint, image, size = 28 }: { endpoint: Endpoint; image?: string; size?: number }) {
  if (endpoint.kind === 'asset') return <AssetIcon symbol={endpoint.asset.symbol} size={size} />
  return <TokenAvatar address={endpoint.info.token} symbol={endpoint.info.symbol} image={image} size={size} />
}

interface SwapBoxProps {
  label: string
  endpoint: Endpoint
  image?: string
  balanceText: string
  amount: string
  onAmount?: (value: string) => void
  usdText: string
  /** Percent chips (25, 50, 75) and MAX, shown on the sell side only. */
  onChip?: (percent: number | 'max') => void
  onSelect: () => void
  disabled?: boolean
  footer?: ReactNode
}

/** One side of the swap: label and balance, a big amount, its USD value and the token picker. */
export function SwapBox({ label, endpoint, image, balanceText, amount, onAmount, usdText, onChip, onSelect, disabled, footer }: SwapBoxProps) {
  const symbol = endpoint.kind === 'asset' ? endpoint.asset.symbol : endpoint.info.symbol
  return (
    <section className="rounded-3xl p-5 sm:p-6" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }} aria-label={label}>
      <div className="flex items-center justify-between gap-3 text-sm" style={{ color: 'var(--muted)' }}>
        <span className="font-medium">{label}</span>
        <span className="tabular-nums">Balance {balanceText}</span>
      </div>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-40">
          <input
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            placeholder="0"
            aria-label={`${label} amount`}
            value={amount}
            readOnly={!onAmount}
            disabled={disabled}
            onChange={(event) => onAmount?.(event.target.value.replace(/,/g, '.').replace(/[^0-9.]/g, ''))}
            className="display w-full min-w-0 bg-transparent text-4xl tabular-nums outline-none placeholder:opacity-40 sm:text-5xl"
            style={{ color: onAmount ? 'var(--ink)' : 'var(--muted)' }}
          />
          <p className="mono mt-1 text-sm" style={{ color: 'var(--subtle)' }}>{usdText}</p>
        </div>

        <div className="flex flex-col items-end gap-3">
          {onChip && (
            <div className="flex flex-wrap justify-end gap-1.5">
              {([25, 50, 75, 'max'] as const).map((percent) => (
                <button
                  key={percent}
                  type="button"
                  onClick={() => onChip(percent)}
                  className="min-h-8 rounded-lg px-2.5 text-xs font-bold"
                  style={{ background: 'rgb(var(--tint) / 0.08)', border: '1px solid var(--border)', color: 'var(--ink-2)' }}
                >
                  {percent === 'max' ? 'MAX' : `${percent}%`}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={onSelect}
            aria-label={`${label}: choose token, now ${symbol}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-full py-1.5 pl-2 pr-3 text-sm font-bold"
            style={{ background: 'rgb(var(--tint) / 0.08)', border: '1px solid var(--border)', color: 'var(--ink)' }}
          >
            <EndpointLogo endpoint={endpoint} image={image} size={28} />
            {symbol}
            <ChevronDown className="size-4" aria-hidden="true" style={{ color: 'var(--muted)' }} />
          </button>
        </div>
      </div>
      {footer}
    </section>
  )
}
