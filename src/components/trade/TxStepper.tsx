import { Check, Loader2, X } from 'lucide-react'
import { explorerTx } from '@/lib/chain'
import type { StepId, StepStatus } from '@/lib/multiAssetFlow'

export interface StepView {
  id: StepId
  label: string
  status: StepStatus
  hash?: string
}

/** Approve > Swap > Buy/Sell > Confirmed > Finalized, each with its status and a QMSScan link once it has a hash. */
export function TxStepper({ steps }: { steps: StepView[] }) {
  return (
    <ol className="space-y-2 rounded-2xl p-4 text-sm glass-inner" aria-label="Transaction progress">
      {steps.map((step, index) => (
        <li key={step.id} className="flex items-center gap-3">
          <span
            className="grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-bold"
            style={{
              background: step.status === 'done' ? 'var(--success)' : step.status === 'error' ? 'var(--danger)' : step.status === 'active' ? 'var(--accent)' : 'rgb(var(--tint) / 0.1)',
              color: step.status === 'idle' ? 'var(--subtle)' : step.status === 'active' ? 'var(--on-accent)' : 'var(--on-solid)',
            }}
          >
            {step.status === 'done' ? <Check className="size-3.5" /> : step.status === 'error' ? <X className="size-3.5" /> : step.status === 'active' ? <Loader2 className="size-3.5 animate-spin" /> : index + 1}
          </span>
          <span className="flex-1 font-medium" style={{ color: step.status === 'idle' ? 'var(--subtle)' : 'var(--ink)' }}>{step.label}</span>
          {step.hash && (
            <a className="mono text-[11px] underline underline-offset-2" style={{ color: 'var(--muted)' }} href={explorerTx(step.hash)} target="_blank" rel="noopener noreferrer">
              {step.hash.slice(0, 8)}…{step.hash.slice(-6)}
            </a>
          )}
        </li>
      ))}
    </ol>
  )
}
