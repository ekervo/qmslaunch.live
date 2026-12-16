import { END_FEE_BPS, FEE_DECAY_BPS_PER_SEC, FEE_DECAY_SECONDS, START_FEE_BPS } from './chain'

/** Anti-sniper window state for a token launched at `createdAt` (unix seconds). */
export interface FeeState {
  feeBps: number
  elapsedSeconds: number
  secondsLeft: number
  inWindow: boolean
  /** 0 at the end of the window (1.00%), 1 at launch (10.00%). */
  progress: number
}

/** Mirror of the contract's fee schedule: 10.00% at t=0 falling 0.15% per second to 1.00% at t=60s. */
export function feeStateAt(createdAt: bigint, nowMs: number): FeeState {
  const elapsed = Math.max(0, Math.floor(nowMs / 1000 - Number(createdAt)))
  if (elapsed >= FEE_DECAY_SECONDS) {
    return { feeBps: END_FEE_BPS, elapsedSeconds: elapsed, secondsLeft: 0, inWindow: false, progress: 0 }
  }
  const feeBps = START_FEE_BPS - elapsed * FEE_DECAY_BPS_PER_SEC
  return {
    feeBps,
    elapsedSeconds: elapsed,
    secondsLeft: FEE_DECAY_SECONDS - elapsed,
    inWindow: true,
    progress: (feeBps - END_FEE_BPS) / (START_FEE_BPS - END_FEE_BPS),
  }
}
