import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ConnectKitButton } from 'connectkit'
import { toast } from 'sonner'
import { encodeFunctionData, formatEther } from 'viem'
import { ArrowUpRight, Wallet } from 'lucide-react'
import { useAccount, useBalance } from 'wagmi'
import { ProfileHeader } from '@/components/ProfileHeader'
import { QuantumBackground } from '@/components/QuantumBackground'
import { StatusBadge, stageOf } from '@/components/StatusBadge'
import { TokenAvatar } from '@/components/TokenAvatar'
import { useMyHoldings, useMyTrades, type MyTrade } from '@/hooks/useMyActivity'
import { useNow } from '@/hooks/useNow'
import { useTokensMetadata } from '@/hooks/useTokenMetadata'
import { useTokenList, usePendingCreatorFees, type TokenInfo } from '@/hooks/useTokens'
import { useTx } from '@/hooks/useTx'
import { explorerTx, LAUNCHPAD_ADDRESS, QMS_CHAIN_ID } from '@/lib/chain'
import { isUserCancel, parseTxError } from '@/lib/errors'
import { formatPrice, formatQms, formatTokens, shortAddress, timeAgo } from '@/lib/format'
import { launchpadAbi } from '@/lib/launchpadAbi'
import { Link } from '@/lib/router'

type Tab = 'holdings' | 'created' | 'trades'

const priceOf = (info: TokenInfo) => (info.virtualTokens === 0n ? 0n : (info.virtualQms * 10n ** 18n) / info.virtualTokens)
const valueOf = (info: TokenInfo, balance: bigint) => (balance * priceOf(info)) / 10n ** 18n

function StatCard({ label, value, hint, children }: { label: string; value: string; hint?: string; children?: React.ReactNode }) {
  return (
    <div className="glass-card rounded-2xl p-4">
      <div className="text-[11px] font-semibold uppercase tracking-[0.1em]" style={{ color: 'var(--subtle)' }}>{label}</div>
      <div className="display mt-1 text-2xl tabular-nums">{value}</div>
      {hint ? <div className="mt-1 text-xs text-pretty" style={{ color: 'var(--subtle)' }}>{hint}</div> : null}
      {children}
    </div>
  )
}

function EmptyRow({ text, cols }: { text: string; cols: number }) {
  return (
    <tr>
      <td colSpan={cols} className="px-4 py-10 text-center text-sm" style={{ color: 'var(--muted)' }}>{text}</td>
    </tr>
  )
}

export function ProfilePage() {
  const { address, isConnected } = useAccount()
  const queryClient = useQueryClient()
  const { data: balance } = useBalance({ address, chainId: QMS_CHAIN_ID, query: { refetchInterval: 8_000 } })
  const { data: list } = useTokenList()
  const { data: holdings, isLoading: holdingsLoading } = useMyHoldings()
  const { data: tradeData, isLoading: tradesLoading } = useMyTrades()
  const { data: pending } = usePendingCreatorFees()
  const { send, busy } = useTx()
  const nowMs = useNow(30_000)
  const [tab, setTab] = useState<Tab>('holdings')
  const metadata = useTokensMetadata(list?.tokens ?? [])

  const tokenByAddress = useMemo(() => new Map((list?.tokens ?? []).map((info) => [info.token.toLowerCase(), info])), [list])
  const created = useMemo(
    () => (list?.tokens ?? []).filter((info) => address !== undefined && info.creator.toLowerCase() === address.toLowerCase()),
    [list, address],
  )
  const trades = useMemo(() => [...(tradeData?.trades ?? [])].reverse(), [tradeData])

  const portfolio = (holdings ?? []).reduce((sum, holding) => sum + valueOf(holding.info, holding.balance), 0n)

  // Curve PnL: for every token the wallet traded on the curve, value held + QMS received - QMS spent.
  const pnl = useMemo(() => {
    const perToken = new Map<string, { spent: bigint; received: bigint }>()
    for (const trade of tradeData?.trades ?? []) {
      const entry = perToken.get(trade.token.toLowerCase()) ?? { spent: 0n, received: 0n }
      if (trade.isBuy) entry.spent += trade.qms
      else entry.received += trade.qms - trade.fee
      perToken.set(trade.token.toLowerCase(), entry)
    }
    let total = 0n
    for (const [token, entry] of perToken) {
      const held = holdings?.find((holding) => holding.info.token.toLowerCase() === token)
      total += (held ? valueOf(held.info, held.balance) : 0n) + entry.received - entry.spent
    }
    return total
  }, [tradeData, holdings])

  const claim = async () => {
    if (!LAUNCHPAD_ADDRESS || !address) return
    try {
      const receipt = await send({
        to: LAUNCHPAD_ADDRESS,
        data: encodeFunctionData({ abi: launchpadAbi, functionName: 'claimCreatorFees', args: [address] }),
      })
      toast.success('Creator fees claimed', {
        action: { label: 'View', onClick: () => window.open(explorerTx(receipt.transactionHash), '_blank', 'noopener') },
      })
      await queryClient.invalidateQueries({ queryKey: ['pending-fees'] })
    } catch (error) {
      if (!isUserCancel(error)) toast.error(parseTxError(error))
    }
  }

  return (
    <main className="relative isolate mx-auto max-w-7xl px-4 pb-24 pt-10">
      <QuantumBackground />
      {isConnected && address ? (
        <ProfileHeader address={address} />
      ) : (
        <div className="mb-8">
          <h1 className="display text-4xl font-bold sm:text-5xl">Profile</h1>
          <p className="mt-2 max-w-xl text-pretty" style={{ color: 'var(--muted)' }}>
            Your name, balance, tokens, trades and creator earnings on QMS PAD, in one place.
          </p>
        </div>
      )}

      {!isConnected || !address ? (
        <div
          className="relative overflow-hidden rounded-3xl px-6 py-16 text-center"
          style={{ border: '1px dashed var(--border)', background: 'radial-gradient(60% 120% at 50% -20%, var(--accent-soft), transparent 70%)' }}
        >
          <h2 className="display text-xl">Connect your wallet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-pretty" style={{ color: 'var(--muted)' }}>
            See your portfolio and curve PnL, claim creator fees and review every trade you made on QMS PAD.
          </p>
          <ConnectKitButton.Custom>
            {({ show }) => (
              <button
                onClick={show}
                className="mx-auto mt-6 inline-flex min-h-12 items-center gap-2 rounded-full px-6 text-sm font-bold transition-transform hover:scale-[1.03] active:scale-[0.98]"
                style={{ background: 'var(--accent)', color: 'var(--on-accent)', boxShadow: '0 10px 28px -8px rgba(240,221,72,0.8)' }}
              >
                <Wallet className="size-4" /> Connect wallet
              </button>
            )}
          </ConnectKitButton.Custom>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="QMS balance" value={`${balance ? formatQms(balance.value, 3) : '0'} QMS`} />
            <StatCard label="Portfolio value" value={`${formatQms(portfolio, 3)} QMS`} hint="Tokens you hold, at their last curve price." />
            <StatCard
              label="Curve PnL"
              value={`${pnl > 0n ? '+' : ''}${Number(formatEther(pnl)).toLocaleString('en-US', { maximumFractionDigits: 3 })} QMS`}
              hint="Bonding-curve trades only. DEX swaps and transfers are not counted."
            />
            <StatCard label="Creator fees to claim" value={`${formatQms(pending ?? 0n, 4)} QMS`} hint="Only fees a wallet could not receive directly. Others are paid per trade.">
              <button
                onClick={() => void claim()}
                disabled={busy || !pending || pending === 0n}
                className="mt-3 inline-flex min-h-10 items-center rounded-full px-4 text-xs font-bold disabled:opacity-50"
                style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
              >
                {busy ? 'Claiming...' : 'Claim fees'}
              </button>
            </StatCard>
          </div>

          <div className="mb-3 mt-8 flex gap-1 rounded-full p-1" style={{ background: 'var(--surface)', border: '1px solid var(--border)', width: 'fit-content' }} role="tablist">
            {(
              [
                ['holdings', `Holdings (${holdings?.length ?? 0})`],
                ['created', `Created (${created.length})`],
                ['trades', `Trades (${trades.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className="min-h-10 rounded-full px-4 text-sm font-semibold"
                style={{ background: tab === key ? 'var(--accent)' : 'transparent', color: tab === key ? 'var(--on-accent)' : 'var(--muted)' }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="glass-card overflow-hidden rounded-3xl">
            <div className="overflow-x-auto">
              {tab === 'holdings' ? (
                <table className="data-table w-full min-w-[640px] border-collapse text-sm">
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border)' }}>
                      <th className="px-4 py-3 text-left">Token</th>
                      <th className="px-3 py-3 text-right">Balance</th>
                      <th className="px-3 py-3 text-right">Price</th>
                      <th className="px-3 py-3 text-right">Value</th>
                      <th className="px-3 py-3 text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {holdingsLoading ? (
                      <EmptyRow text="Reading your balances..." cols={5} />
                    ) : !holdings || holdings.length === 0 ? (
                      <EmptyRow text="You do not hold any launched token yet." cols={5} />
                    ) : (
                      holdings.map(({ info, balance: held }) => (
                        <tr key={info.token} style={{ borderBottom: '1px solid var(--border)' }}>
                          <td className="px-4 py-3">
                            <Link to={`/token/${info.token}`} className="flex items-center gap-3">
                              <TokenAvatar address={info.token} symbol={info.symbol} image={metadata.get(info.token.toLowerCase())?.image} size={36} />
                              <span>
                                <span className="block font-semibold">{info.name}</span>
                                <span className="mono text-xs" style={{ color: 'var(--subtle)' }}>{info.symbol}</span>
                              </span>
                            </Link>
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">{formatTokens(held)}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{formatPrice(priceOf(info))}</td>
                          <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatQms(valueOf(info, held), 3)} QMS</td>
                          <td className="px-3 py-3"><StatusBadge stage={stageOf(info)} /></td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              ) : tab === 'created' ? (
                <table className="data-table w-full min-w-[640px] border-collapse text-sm">
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border)' }}>
                      <th className="px-4 py-3 text-left">Token</th>
                      <th className="px-3 py-3 text-right">Age</th>
                      <th className="px-3 py-3 text-right">Raised</th>
                      <th className="px-3 py-3 text-left">Status</th>
                      <th className="px-3 py-3 text-right"><span className="sr-only">Open</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {created.length === 0 ? (
                      <EmptyRow text="You have not launched a token yet." cols={5} />
                    ) : (
                      created.map((info) => (
                        <tr key={info.token} style={{ borderBottom: '1px solid var(--border)' }}>
                          <td className="px-4 py-3">
                            <Link to={`/token/${info.token}`} className="flex items-center gap-3">
                              <TokenAvatar address={info.token} symbol={info.symbol} image={metadata.get(info.token.toLowerCase())?.image} size={36} />
                              <span>
                                <span className="block font-semibold">{info.name}</span>
                                <span className="mono text-xs" style={{ color: 'var(--subtle)' }}>{info.symbol}</span>
                              </span>
                            </Link>
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--muted)' }}>{timeAgo(Number(info.createdAt), nowMs)}</td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {formatQms(info.realQms, 2)} / {formatQms(info.graduationTargetAtCreate, 0)} QMS
                          </td>
                          <td className="px-3 py-3"><StatusBadge stage={stageOf(info)} /></td>
                          <td className="px-3 py-3 text-right">
                            <Link to={`/token/${info.token}`} aria-label={`Open ${info.name}`} className="inline-flex size-9 items-center justify-center rounded-full" style={{ border: '1px solid var(--border)' }}>
                              <ArrowUpRight className="size-4" />
                            </Link>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="data-table w-full min-w-[720px] border-collapse text-sm">
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border)' }}>
                      <th className="px-4 py-3 text-left">Token</th>
                      <th className="px-3 py-3 text-left">Side</th>
                      <th className="px-3 py-3 text-right">QMS</th>
                      <th className="px-3 py-3 text-right">Tokens</th>
                      <th className="px-3 py-3 text-right">Price</th>
                      <th className="px-3 py-3 text-right">When</th>
                      <th className="px-3 py-3 text-right"><span className="sr-only">Transaction</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {tradesLoading ? (
                      <EmptyRow text="Reading your trades from the chain..." cols={7} />
                    ) : trades.length === 0 ? (
                      <EmptyRow text="No bonding-curve trades from this wallet yet." cols={7} />
                    ) : (
                      trades.slice(0, 100).map((trade: MyTrade) => {
                        const info = tokenByAddress.get(trade.token.toLowerCase())
                        return (
                          <tr key={trade.id} style={{ borderBottom: '1px solid var(--border)' }}>
                            <td className="px-4 py-3">
                              <Link to={`/token/${trade.token}`} className="font-semibold">{info?.symbol ?? shortAddress(trade.token)}</Link>
                            </td>
                            <td className="px-3 py-3 font-semibold" style={{ color: trade.isBuy ? 'var(--success)' : 'var(--danger)' }}>{trade.isBuy ? 'Buy' : 'Sell'}</td>
                            <td className="px-3 py-3 text-right tabular-nums">{formatQms(trade.qms, 4)}</td>
                            <td className="px-3 py-3 text-right tabular-nums">{formatTokens(trade.tokens)}</td>
                            <td className="px-3 py-3 text-right tabular-nums">{formatPrice(trade.price)}</td>
                            <td className="px-3 py-3 text-right" style={{ color: 'var(--muted)' }}>{timeAgo(trade.time, nowMs)}</td>
                            <td className="px-3 py-3 text-right">
                              <a href={explorerTx(trade.hash)} target="_blank" rel="noopener noreferrer" aria-label="View transaction" className="inline-flex size-9 items-center justify-center rounded-full" style={{ border: '1px solid var(--border)' }}>
                                <ArrowUpRight className="size-4" />
                              </a>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}
    </main>
  )
}
