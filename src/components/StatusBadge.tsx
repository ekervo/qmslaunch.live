import { Flame, GraduationCap, Activity } from 'lucide-react'
import type { TokenInfo } from '@/hooks/useTokens'

export type TokenStage = 'curve' | 'pending' | 'graduated'

export function stageOf(info: Pick<TokenInfo, 'graduated' | 'realQms' | 'curveTokensRemaining' | 'graduationTargetAtCreate'>): TokenStage {
  if (info.graduated) return 'graduated'
  if (info.realQms >= info.graduationTargetAtCreate || info.curveTokensRemaining === 0n) return 'pending'
  return 'curve'
}

export function StatusBadge({ stage, version = 1 }: { stage: TokenStage; version?: 1 | 2 }) {
  if (stage === 'graduated') {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
        style={{ background: 'rgba(0,229,176,0.14)', color: 'var(--success)' }}
      >
        <Flame className="size-3" /> Graduated &amp; LP {version === 2 ? 'Locked' : 'Burned'}
      </span>
    )
  }
  if (stage === 'pending') {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
        style={{ background: 'rgba(241,194,125,0.14)', color: 'var(--warn)' }}
      >
        <GraduationCap className="size-3" /> Ready to graduate
      </span>
    )
  }
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
      style={{ background: 'rgba(240,221,72,0.14)', color: 'var(--accent-text)' }}
    >
      <Activity className="size-3" /> Live on curve
    </span>
  )
}
