import { useState } from 'react'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import type { TokenInfo } from '@/hooks/useTokens'
import { explorerToken } from '@/lib/chain'
import { CurrencyToggle } from '@/components/CurrencyToggle'
import { useMoney } from '@/hooks/useMoney'
import { shortAddress, timeAgo } from '@/lib/format'
import { useNow } from '@/hooks/useNow'
import { useProfileNames } from '@/hooks/useProfileNames'
import { StatusBadge, stageOf } from '@/components/StatusBadge'
import { TokenAvatar } from '@/components/TokenAvatar'

interface TokenHeaderProps {
  info: TokenInfo
  image: string | undefined
  marketCap: number
  price: number
  change24h: number
}

export function TokenHeader({ info, image, marketCap, change24h }: TokenHeaderProps) {
  const money = useMoney()
  const creatorName = useProfileNames([info.creator]).get(info.creator.toLowerCase())
  const now = useNow(30_000)
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(info.token)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1_500)
    } catch {
      toast.error('Copy failed. Select the address manually.')
    }
  }
  const changeColor = change24h > 0 ? 'var(--success)' : change24h < 0 ? 'var(--danger)' : 'var(--subtle)'

  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 items-center gap-4">
        <TokenAvatar address={info.token} symbol={info.symbol} image={image} size={72} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="display truncate text-3xl font-bold sm:text-4xl">{info.name}</h1>
            <span className="mono rounded-lg px-2.5 py-1 text-sm font-semibold" style={{ background: 'rgb(var(--tint) / 0.08)' }}>{info.symbol}</span>
            <StatusBadge stage={stageOf(info)} version={info.version} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm" style={{ color: 'var(--subtle)' }}>
            <button onClick={() => void copy()} className="mono flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs" style={{ background: 'rgb(var(--tint) / 0.06)', border: '1px solid var(--border)' }} aria-label="Copy token address">
              {shortAddress(info.token)} {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
            </button>
            <span>
              by <span className="mono font-semibold" style={{ color: 'var(--ink-2)' }}>{creatorName || shortAddress(info.creator)}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>{timeAgo(Number(info.createdAt), now)}</span>
            <span aria-hidden="true">·</span>
            <a href={explorerToken(info.token)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 underline underline-offset-2">
              Explorer <ExternalLink className="size-3" />
            </a>
          </div>
        </div>
      </div>
      <div className="text-right">
        <div className="label-caps">Market cap</div>
        <div className="display text-3xl font-bold tabular-nums sm:text-4xl">{money.qms(marketCap, 'compact')}</div>
        <CurrencyToggle className="mt-1" />
        <div className="text-sm font-semibold tabular-nums" style={{ color: changeColor }}>
          {change24h > 0 ? '+' : ''}
          {Math.abs(change24h) < 0.005 ? '0' : change24h.toFixed(2)}%
        </div>
      </div>
    </header>
  )
}
