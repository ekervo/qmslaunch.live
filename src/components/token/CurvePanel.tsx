import { ExternalLink } from 'lucide-react'
import type { TokenInfo } from '@/hooks/useTokens'
import { DEAD_ADDRESS, explorerAddress } from '@/lib/chain'
import { formatCompact, formatQms, shortAddress } from '@/lib/format'
import { GraduationBar } from '@/components/GraduationBar'
import { StatusBadge, stageOf } from '@/components/StatusBadge'
import { FeeMeter } from '@/components/FeeMeter'

interface CurvePanelProps {
  info: TokenInfo
  creationFee: bigint | undefined
}

export function CurvePanel({ info, creationFee }: CurvePanelProps) {
  const stage = stageOf(info)
  const target = info.graduationTargetAtCreate
  const targetNumber = Number(target) / 1e18
  return (
    <section className="glass-card rounded-3xl p-5" aria-labelledby="curve-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="curve-heading" className="display text-xl font-bold">Bonding curve</h2>
        <StatusBadge stage={stage} version={info.version} />
      </div>

      <p className="mt-2 text-sm text-pretty" style={{ color: 'var(--muted)' }}>
        {stage === 'graduated' ? (
          <>
            Graduated. Liquidity lives on the QWAP router, pair{' '}
            <a href={explorerAddress(info.pair)} target="_blank" rel="noopener noreferrer" className="mono inline-flex items-center gap-1 underline underline-offset-2">
              {shortAddress(info.pair)} <ExternalLink className="size-3" />
            </a>
            .{' '}
            {info.version === 2 ? (
              'The pair was created at graduation and its LP tokens went to the launchpad\'s permanent vault, so the liquidity can never be withdrawn.'
            ) : (
              <>
                The LP tokens were sent to{' '}
                <a href={explorerAddress(DEAD_ADDRESS)} target="_blank" rel="noopener noreferrer" className="mono underline underline-offset-2">
                  {shortAddress(DEAD_ADDRESS)}
                </a>{' '}
                and burned, so the liquidity can never be withdrawn.
              </>
            )}
          </>
        ) : stage === 'pending' ? (
          'The curve is full. Anyone can press "Graduate to Router" to move the liquidity to QWAP.'
        ) : (
          `The curve sells 800M of the 1B supply. When it has raised ${formatQms(target, 0)} QMS, the QMS plus the 200M reserved tokens are added to the DEX at the final curve price and the LP tokens are ${info.version === 2 ? 'locked in a permanent vault' : 'burned'}.`
        )}
      </p>

      <div className="mt-4">
        <GraduationBar realQms={info.realQms} target={target} graduated={info.graduated} />
      </div>

      {stage === 'curve' && (
        <div className="mt-4">
          <FeeMeter createdAt={info.createdAt} />
        </div>
      )}

      <div className="mt-4 rounded-2xl p-4 text-sm text-pretty glass-inner" style={{ color: 'var(--muted)' }}>
        <div className="mb-1 font-semibold" style={{ color: 'var(--ink-2)' }}>How fees work</div>
        Every curve trade pays an anti-sniper fee that starts at 10% and falls 0.15% each second to 1% after the first 60
        seconds. 70% of the fee goes to the token creator and 30% to the platform, paid in the same transaction.
        {creationFee !== undefined && <> Creating a token costs a one-time {formatQms(creationFee)} QMS fee.</>} Tokens
        of this launch start at about {formatCompact(targetNumber * 0.3125)} QMS market cap and graduate at about{' '}
        {formatCompact(targetNumber * 5)} QMS, after {formatCompact(targetNumber)} QMS is raised on the curve.
      </div>
    </section>
  )
}
