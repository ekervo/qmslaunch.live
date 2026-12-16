interface RowProps {
  label: string
  value: string
  strong?: boolean
  tone?: 'warn'
}

/** One label/value line inside a quote summary `<dl>`. */
export function Row({ label, value, strong, tone }: RowProps) {
  const color = tone === 'warn' ? 'var(--warn)' : undefined
  return (
    <div className="flex items-center justify-between gap-3">
      <dt style={{ color: color ?? 'var(--subtle)' }}>{label}</dt>
      <dd className={`tabular-nums ${strong ? 'font-bold' : 'font-medium'}`} style={{ color: color ?? 'var(--ink)' }}>
        {value}
      </dd>
    </div>
  )
}
