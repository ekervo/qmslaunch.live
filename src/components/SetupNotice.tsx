import { Rocket } from 'lucide-react'
import { PRIMARY_LAUNCHPAD, QWAP_ROUTER_ADDRESS } from '@/lib/chain'

/** Shown until the deployed launchpad address is configured. */
export function SetupNotice() {
  if (PRIMARY_LAUNCHPAD) return null
  return (
    <section className="glass-card rounded-3xl p-5">
      <div className="flex items-center gap-2">
        <Rocket className="size-5" style={{ color: 'var(--accent-text)' }} />
        <h2 className="display text-xl font-bold">Connect a deployed launchpad</h2>
      </div>
      <p className="mt-2 max-w-prose text-sm text-pretty" style={{ color: 'var(--muted)' }}>
        This app reads live data from a deployed QMSLaunchpad contract. Deploy it to QMS Testnet 2, then add the
        addresses to <span className="mono">.env</span> and restart the dev server.
      </p>
      <pre
        className="mono mt-3 overflow-x-auto rounded-2xl p-4 text-xs leading-relaxed glass-inner"
        style={{ color: 'var(--ink-2)' }}
      >
        {`bun run deploy:qms            # forge script ... --legacy
NEXT_PUBLIC_LAUNCHPAD_ADDRESS=0x...   # printed by the deploy
NEXT_PUBLIC_QWAP_ROUTER_ADDRESS=0x... # QWAP router`}
      </pre>
      <ul className="mt-3 space-y-1 text-xs" style={{ color: 'var(--subtle)' }}>
        <li>Launchpad address: {PRIMARY_LAUNCHPAD ?? 'not set'}</li>
        <li>QWAP router address: {QWAP_ROUTER_ADDRESS ?? 'not set'}</li>
      </ul>
    </section>
  )
}
