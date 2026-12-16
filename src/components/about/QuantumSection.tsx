import { Hash, KeyRound, ShieldCheck } from 'lucide-react'
import { Link } from '@/lib/router'
import { Reveal, SectionHeading } from './Reveal'

const LAYERS = [
  {
    icon: Hash,
    layer: 'Block production',
    signature: 'No signatures',
    body: 'Miners prove useful work and win a hash lottery. Security rests on hash functions, which quantum computers do not break.',
  },
  {
    icon: ShieldCheck,
    layer: 'Finality',
    signature: 'ML-DSA-44 + Ed25519',
    body: 'Finalizers lock blocks with a hybrid signature. Both parts must verify, so one broken scheme is not enough to forge finality.',
  },
  {
    icon: KeyRound,
    layer: 'Your transactions',
    signature: 'Ethereum ECDSA (today)',
    body: 'Wallet transactions, including every launch and trade here, still use standard Ethereum signatures for wallet compatibility.',
  },
] as const

function SignatureBlock({ name, detail, sizes }: { name: string; detail: string; sizes: string }) {
  return (
    <div className="flex-1 rounded-2xl p-4" style={{ background: 'var(--surface-strong)', border: '1px solid var(--border)' }}>
      <div className="mono text-sm font-bold">{name}</div>
      <div className="mt-1 text-xs text-pretty" style={{ color: 'var(--muted)' }}>{detail}</div>
      <div className="mono mt-3 text-[11px]" style={{ color: 'var(--subtle)' }}>{sizes}</div>
    </div>
  )
}

export function QuantumSection() {
  return (
    <section className="mx-auto max-w-7xl px-4 py-16" aria-labelledby="quantum-title">
      <SectionHeading
        title="Built for the post-quantum era"
        body="QMS is a layer-1 chain designed to stay safe when quantum computers arrive. Each layer picks the cryptography that fits it."
      />
      <div className="grid gap-4 lg:grid-cols-3">
        {LAYERS.map((layer, index) => (
          <Reveal key={layer.layer} delay={index * 0.08}>
            <article className="h-full rounded-3xl p-5" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
              <div className="mb-4 flex size-11 items-center justify-center rounded-xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent-hover)' }}>
                <layer.icon className="size-5" />
              </div>
              <div className="text-xs font-semibold uppercase tracking-[0.1em]" style={{ color: 'var(--subtle)' }}>{layer.layer}</div>
              <h3 className="display mt-1 text-xl">{layer.signature}</h3>
              <p className="mt-2 text-sm text-pretty" style={{ color: 'var(--muted)' }}>{layer.body}</p>
            </article>
          </Reveal>
        ))}
      </div>

      <Reveal delay={0.1}>
        <div className="mt-6 rounded-3xl p-5 sm:p-6" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <h3 className="display text-lg">The hybrid finality signature</h3>
          <p className="mt-1 max-w-2xl text-sm text-pretty" style={{ color: 'var(--muted)' }}>
            A block is final only when both signatures verify. ML-DSA-44 is the lattice-based scheme standardized by NIST (FIPS 204). Ed25519 is the
            widely deployed classical scheme. Together they stay secure as long as either one holds.
          </p>
          <div className="mt-5 flex flex-col items-stretch gap-3 md:flex-row md:items-center">
            <SignatureBlock name="ML-DSA-44" detail="Post-quantum, lattice-based" sizes="public key 1,312 B · signature 2,420 B" />
            <div className="display self-center rounded-full px-4 py-2 text-sm" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }} aria-label="and">
              AND
            </div>
            <SignatureBlock name="Ed25519" detail="Classical, battle-tested" sizes="public key 32 B · signature 64 B" />
            <div className="self-center text-xl" style={{ color: 'var(--subtle)' }} aria-hidden="true">→</div>
            <div className="flex-1 rounded-2xl p-4 text-center" style={{ background: 'var(--accent-soft)', border: '1px solid rgba(240,221,72,0.4)' }}>
              <div className="display text-base">Block final</div>
              <div className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>about 20 seconds on average</div>
            </div>
          </div>
          <p className="mt-4 text-xs text-pretty" style={{ color: 'var(--subtle)' }}>
            Source: the QMS documentation and white paper. In the current release the finalizer set is permissioned. This launchpad adds no cryptography of its own.{' '}
            <Link to="/docs/quantum-finality" className="font-semibold underline" style={{ color: 'var(--ink)' }}>
              Read how it affects you
            </Link>
          </p>
        </div>
      </Reveal>
    </section>
  )
}
