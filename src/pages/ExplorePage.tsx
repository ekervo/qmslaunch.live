import { ExternalLink, Info } from 'lucide-react'
import { FinalityBadge } from '@/components/FinalityBadge'
import type { Address } from 'viem'
import { QuantumBackground } from '@/components/QuantumBackground'
import { SetupNotice } from '@/components/SetupNotice'
import { TokenTable } from '@/components/TokenTable'
import { useLaunchParams } from '@/hooks/useTokens'
import { PRIMARY_LAUNCHPAD, QMS_EXPLORER_URL, QWAP_ROUTER_ADDRESS, explorerAddress } from '@/lib/chain'
import { Link } from '@/lib/router'
import { formatQms } from '@/lib/format'

interface ExplorePageProps {
  onOpen: (token: Address) => void
}

export function ExplorePage({ onOpen }: ExplorePageProps) {
  const { data: params } = useLaunchParams()
  return (
    <main className="relative isolate mx-auto max-w-7xl px-4 pb-24 pt-10">
      <QuantumBackground />
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="display text-4xl font-bold sm:text-5xl">Launches</h1>
          <p className="mt-2" style={{ color: 'var(--muted)' }}>Fair-launch tokens on a bonding curve.</p>
        </div>
        <Link
          to="/create"
          className="flex min-h-12 items-center rounded-full px-6 text-sm font-bold transition-transform hover:scale-[1.03] active:scale-[0.98]"
          style={{ background: 'var(--accent)', color: 'var(--on-accent)', boxShadow: '0 10px 28px -8px rgba(240,221,72,0.8)' }}
        >
          Launch a token
        </Link>
      </div>

      <aside
        className="mb-8 rounded-2xl p-4 text-sm text-pretty"
        style={{ background: 'var(--accent-soft)', border: '1px solid rgba(240,221,72,0.35)', color: 'var(--ink-2)' }}
      >
        <p className="mb-1 flex items-center gap-2 font-bold" style={{ color: 'var(--ink)' }}>
          <Info className="size-4 shrink-0" /> Testnet scale
        </p>
        <p>
          Test QMS has no real value.{' '}
          {params ? (
            <>
              New tokens start at about {formatQms((params.graduationTarget * 5n) / 16n, 1)} QMS market cap and graduate
              to the router at about {formatQms(params.graduationTarget * 5n, 0)} QMS, after{' '}
              {formatQms(params.graduationTarget, 0)} QMS is raised on the curve.
            </>
          ) : (
            'Each token graduates to the router once its curve has raised the graduation target.'
          )}{' '}
          Fees: a 10% anti-sniper trading fee that falls to 1% over the first 60 seconds, split 70% creator / 30%
          platform{params ? `, plus a ${formatQms(params.creationFee)} QMS creation fee` : ''}.
        </p>
      </aside>

      <div className="mb-6 empty:hidden">
        <SetupNotice />
      </div>

      <TokenTable onOpen={onOpen} />

      <footer className="mt-12 flex flex-wrap items-center gap-x-5 gap-y-3 text-xs" style={{ color: 'var(--subtle)' }}>
        <FinalityBadge variant="full" />
        <Link className="underline underline-offset-2" to="/docs">Docs</Link>
        <Link className="underline underline-offset-2" to="/qwap">Swap on QWAP</Link>
        <a className="flex items-center gap-1 underline underline-offset-2" href={QMS_EXPLORER_URL} target="_blank" rel="noopener noreferrer">
          QMSScan <ExternalLink className="size-3" />
        </a>
        {PRIMARY_LAUNCHPAD && (
          <a className="mono flex items-center gap-1 underline underline-offset-2" href={explorerAddress(PRIMARY_LAUNCHPAD)} target="_blank" rel="noopener noreferrer">
            Launchpad contract <ExternalLink className="size-3" />
          </a>
        )}
        {QWAP_ROUTER_ADDRESS && (
          <a className="mono flex items-center gap-1 underline underline-offset-2" href={explorerAddress(QWAP_ROUTER_ADDRESS)} target="_blank" rel="noopener noreferrer">
            QWAP router <ExternalLink className="size-3" />
          </a>
        )}
      </footer>
    </main>
  )
}
