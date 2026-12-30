import { useCallback, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import type { Address, Hex } from 'viem'
import type { StepView } from '@/components/trade/TxStepper'
import { useTx } from '@/hooks/useTx'
import { QMS_CHAIN_ID } from '@/lib/chain'
import { isUserCancel, parseTxError } from '@/lib/errors'
import { waitFinalized, type StepId, type StepStatus } from '@/lib/multiAssetFlow'
import { executeLeg, legSteps, type Leg } from '@/lib/swapPlan'

export type RunStatus = 'idle' | 'running' | 'review' | 'done'

type StepState = { status: StepStatus; hash?: Hex }
type LegSteps = Partial<Record<StepId, StepState>>

export interface ResumeRecord {
  fromKey: string
  toKey: string
  /** Native QMS the first step left in the wallet. */
  carry: string
  nextLeg: number
  slippageBps: number
}

const sessionKey = (account: Address) => `qms-pad:swap-resume:${account.toLowerCase()}`

export function loadResume(account: Address | undefined): ResumeRecord | undefined {
  if (!account || typeof window === 'undefined') return undefined
  try {
    const raw = window.localStorage.getItem(sessionKey(account))
    return raw ? (JSON.parse(raw) as ResumeRecord) : undefined
  } catch {
    return undefined
  }
}

const saveResume = (account: Address, record: ResumeRecord) => window.localStorage.setItem(sessionKey(account), JSON.stringify(record))
export const clearResume = (account: Address) => window.localStorage.removeItem(sessionKey(account))

interface Plan {
  legs: Leg[]
  fromKey: string
  toKey: string
  slippageBps: number
}

/**
 * Runs a swap plan leg by leg with the user's wallet. After every leg except the last it stops in `review`, so the
 * next leg is quoted again and the user confirms it. The QMS carried between legs is saved so a trade interrupted
 * between two legs can be resumed.
 */
export function useSwapRunner() {
  const { send } = useTx()
  const queryClient = useQueryClient()
  const client = usePublicClient({ chainId: QMS_CHAIN_ID })
  const [status, setStatus] = useState<RunStatus>('idle')
  const [legIndex, setLegIndex] = useState(0)
  const [carry, setCarry] = useState(0n)
  const [error, setError] = useState<string>()
  const [legStates, setLegStates] = useState<LegSteps[]>([])
  const [finalState, setFinalState] = useState<{ confirmed: StepStatus; finalized: StepStatus }>({ confirmed: 'idle', finalized: 'idle' })
  const [finalOut, setFinalOut] = useState<bigint>()
  const [activePlan, setActivePlan] = useState<Plan>()
  const lastHash = useRef<Hex>()

  const refresh = useCallback(async () => {
    for (const key of ['asset-balances', 'my-holdings', 'token', 'tokens', 'dex-v2-pool', 'ext-qwap-pools']) {
      await queryClient.invalidateQueries({ queryKey: [key] })
    }
    await queryClient.invalidateQueries({ queryKey: ['balance'] })
  }, [queryClient])

  const setStep = useCallback((index: number, step: StepId, state: StepStatus, hash?: Hex) => {
    if (hash) lastHash.current = hash
    setLegStates((current) => {
      const next = [...current]
      const legState = { ...(next[index] ?? {}) }
      legState[step] = { status: state, hash: hash ?? legState[step]?.hash }
      next[index] = legState
      return next
    })
  }, [])

  const run = useCallback(
    async (current: Plan, index: number, amountIn: bigint, account: Address) => {
      if (!client) return
      const leg = current.legs[index]
      if (!leg) return
      setStatus('running')
      setLegIndex(index)
      setError(undefined)
      try {
        const result = await executeLeg(
          {
            client,
            account,
            send,
            slippageBps: current.slippageBps,
            onStep: (step, stepStatus, detail) => setStep(index, step, stepStatus, detail?.hash),
          },
          leg,
          amountIn,
        )
        // An approval that was not needed counts as done.
        setLegStates((states) => {
          const next = [...states]
          const legState = { ...(next[index] ?? {}) }
          if (legState.approve === undefined) legState.approve = { status: 'done' }
          next[index] = legState
          return next
        })
        if (index < current.legs.length - 1) {
          setCarry(result.out)
          setLegIndex(index + 1)
          setStatus('review')
          saveResume(account, { fromKey: current.fromKey, toKey: current.toKey, carry: result.out.toString(), nextLeg: index + 1, slippageBps: current.slippageBps })
          await refresh()
          return
        }
        clearResume(account)
        setFinalOut(result.out)
        setStatus('done')
        setFinalState({ confirmed: 'done', finalized: 'active' })
        await refresh()
        const hash = lastHash.current
        const receipt = hash ? await client.getTransactionReceipt({ hash }).catch(() => undefined) : undefined
        const finalized = receipt ? await waitFinalized(client, receipt.blockNumber) : false
        setFinalState({ confirmed: 'done', finalized: finalized ? 'done' : 'idle' })
      } catch (failure) {
        setLegStates((states) => {
          const next = [...states]
          const legState = { ...(next[index] ?? {}) }
          for (const id of Object.keys(legState) as StepId[]) {
            if (legState[id]?.status === 'active') legState[id] = { ...legState[id], status: 'error' }
          }
          next[index] = legState
          return next
        })
        setError(isUserCancel(failure) ? 'You closed the request in your wallet. Nothing was sent. You can try again.' : parseTxError(failure))
        setStatus(index === 0 ? 'idle' : 'review')
        await refresh()
      }
    },
    [client, send, setStep, refresh],
  )

  /** Starts a new swap: runs the first leg. */
  const start = useCallback(
    (next: Plan, amountIn: bigint, account: Address) => {
      setActivePlan(next)
      lastHash.current = undefined
      setLegStates(next.legs.map(() => ({})))
      setFinalState({ confirmed: 'idle', finalized: 'idle' })
      setFinalOut(undefined)
      setCarry(0n)
      return run(next, 0, amountIn, account)
    },
    [run],
  )

  /** Runs the next leg after the user reviewed it. */
  const next = useCallback((amountIn: bigint, account: Address) => (activePlan ? run(activePlan, legIndex, amountIn, account) : Promise.resolve()), [run, activePlan, legIndex])

  /** Re-opens an interrupted swap at the leg it stopped before. */
  const resume = useCallback((record: ResumeRecord, legs: Leg[]) => {
    setActivePlan({ legs, fromKey: record.fromKey, toKey: record.toKey, slippageBps: record.slippageBps })
    lastHash.current = undefined
    setLegStates(legs.map((_, index) => (index < record.nextLeg ? { approve: { status: 'done' }, swap: { status: 'done' }, trade: { status: 'done' } } : {})))
    setFinalState({ confirmed: 'idle', finalized: 'idle' })
    setFinalOut(undefined)
    setCarry(BigInt(record.carry))
    setLegIndex(record.nextLeg)
    setError(undefined)
    setStatus('review')
  }, [])

  const reset = useCallback(() => {
    setStatus('idle')
    setError(undefined)
    setLegStates([])
    setFinalState({ confirmed: 'idle', finalized: 'idle' })
    setFinalOut(undefined)
    setCarry(0n)
    setLegIndex(0)
    setActivePlan(undefined)
  }, [])

  const steps = useMemo<StepView[]>(() => {
    const rows: StepView[] = []
    activePlan?.legs.forEach((leg, index) => {
      for (const { id, label } of legSteps(leg)) {
        const state = legStates[index]?.[id]
        rows.push({ id: `${index}-${id}` as StepView['id'], label, status: state?.status ?? 'idle', hash: state?.hash })
      }
    })
    if (rows.length > 0) {
      rows.push({ id: 'confirmed', label: 'Confirmed', status: finalState.confirmed })
      rows.push({ id: 'finalized', label: 'Finalized', status: finalState.finalized })
    }
    return rows
  }, [activePlan, legStates, finalState])

  return { status, legIndex, carry, error, steps, finalOut, activeLegs: activePlan?.legs, start, next, resume, reset }
}
