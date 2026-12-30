import { useMoney } from '@/hooks/useMoney'

/** QMS / USD switch. USD is an estimate from the QWAP WQMS/USDC pool on testnet and is labelled as such. */
export function CurrencyToggle({ className = '' }: { className?: string }) {
  const { currency, setCurrency, isUsd, usdAvailable } = useMoney()
  return (
    <div className={`inline-flex items-center gap-2 ${className}`}>
      <div
        role="group"
        aria-label="Show values in"
        className="inline-flex rounded-full p-0.5"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
      >
        {(['QMS', 'USD'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={currency === value}
            onClick={() => setCurrency(value)}
            title={value === 'USD' ? 'Estimated Testnet USD from the QWAP WQMS/USDC pool. Not an oracle.' : 'Show values in QMS'}
            className="min-h-8 rounded-full px-3 text-xs font-bold"
            style={{ background: currency === value ? 'var(--accent)' : 'transparent', color: currency === value ? 'var(--on-accent)' : 'var(--muted)' }}
          >
            {value}
          </button>
        ))}
      </div>
      {isUsd && (
        <span className="text-[11px]" style={{ color: usdAvailable ? 'var(--subtle)' : 'var(--warn)' }}>
          {usdAvailable ? 'Estimated Testnet USD' : 'USD price unavailable (N/A)'}
        </span>
      )}
    </div>
  )
}
