import { useCallback, useState } from 'react'
import { useAccount, usePublicClient, useSendTransaction, useSwitchChain } from 'wagmi'
import type { Hex, TransactionReceipt } from 'viem'
import { QMS_CHAIN_ID } from '@/lib/chain'

export type TxPhase = 'idle' | 'switching' | 'signing' | 'confirming'

export interface TxRequest {
  to: `0x${string}`
  data: Hex
  value?: bigint
}

export interface SendOptions {
  /** Called as soon as the wallet returns the transaction hash, before the receipt arrives. */
  onHash?: (hash: Hex) => void
}

/**
 * Sends one transaction on QMS Testnet 2 and waits for it on the `latest` block.
 *
 * - switches the wallet to chain 19480 first
 * - sets explicit EIP-1559 fees (2x base fee + priority) so a rising base fee cannot strand the tx
 * - adds 30% headroom to the gas estimate (QMS estimates are tight)
 * - confirms via latest-block polling, never waiting for `safe` or `finalized`
 */
export function useTx() {
  const { address, chainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const { sendTransactionAsync } = useSendTransaction()
  const publicClient = usePublicClient({ chainId: QMS_CHAIN_ID })
  const [phase, setPhase] = useState<TxPhase>('idle')
  const [lastHash, setLastHash] = useState<Hex | undefined>()

  const send = useCallback(
    async (request: TxRequest, options?: SendOptions): Promise<TransactionReceipt> => {
      if (!address) throw new Error('Connect your wallet first.')
      if (!publicClient) throw new Error('RPC client unavailable.')
      try {
        if (chainId !== QMS_CHAIN_ID) {
          setPhase('switching')
          await switchChainAsync({ chainId: QMS_CHAIN_ID })
        }

        const [block, priority, estimate] = await Promise.all([
          publicClient.getBlock({ blockTag: 'latest' }),
          publicClient.estimateMaxPriorityFeePerGas().catch(() => 0n),
          publicClient.estimateGas({ account: address, to: request.to, data: request.data, value: request.value }),
        ])
        const gas = (estimate * 130n) / 100n
        const fees =
          block.baseFeePerGas != null
            ? { maxFeePerGas: block.baseFeePerGas * 2n + priority, maxPriorityFeePerGas: priority }
            : {}

        setPhase('signing')
        const hash = await sendTransactionAsync({
          chainId: QMS_CHAIN_ID,
          to: request.to,
          data: request.data,
          value: request.value,
          gas,
          ...fees,
        })
        setLastHash(hash)
        options?.onHash?.(hash)

        setPhase('confirming')
        const receipt = await publicClient.waitForTransactionReceipt({
          hash,
          confirmations: 1,
          pollingInterval: 2_000,
          timeout: 180_000,
        })
        if (receipt.status !== 'success') throw new Error('Transaction reverted onchain.')
        return receipt
      } finally {
        setPhase('idle')
      }
    },
    [address, chainId, publicClient, sendTransactionAsync, switchChainAsync],
  )

  return { send, phase, busy: phase !== 'idle', lastHash }
}
