import { formatEther } from 'viem'
import { useLaunchParams } from '@/hooks/useTokens'

const DEFAULT_TARGET = 1_000n * 10n ** 18n
const DEFAULT_FEE = 10n ** 17n

/** Live launch parameters when the contract is configured, otherwise the contract defaults. */
export function useDisplayParams() {
  const { data } = useLaunchParams()
  const target = data?.graduationTarget ?? DEFAULT_TARGET
  const fee = data?.creationFee ?? DEFAULT_FEE
  return {
    live: Boolean(data),
    targetText: Number(formatEther(target)).toLocaleString('en-US', { maximumFractionDigits: 2 }),
    feeText: Number(formatEther(fee)).toLocaleString('en-US', { maximumFractionDigits: 4 }),
    targetNumber: Number(formatEther(target)),
  }
}
