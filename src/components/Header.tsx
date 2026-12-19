import { ConnectKitButton } from 'connectkit'
import { useAccount, useBalance } from 'wagmi'
import { useQueryClient } from '@tanstack/react-query'
import { encodeFunctionData } from 'viem'
import { motion } from 'framer-motion'
import { toast } from 'sonner'
import { Flame, Loader2, Moon, Search, Sun, Wallet } from 'lucide-react'
import { QMS_CHAIN_ID, QMS_FAUCET_URL, explorerTx } from '@/lib/chain'
import { launchpadAbi } from '@/lib/launchpadAbi'
import { formatQms, shortAddress } from '@/lib/format'
import { isUserCancel, parseTxError } from '@/lib/errors'
import { BrandLogo } from '@/components/BrandLogo'
import { FinalityBadge } from '@/components/FinalityBadge'
import { Link, navigate, setQueryParam, useLocation } from '@/lib/router'
import { usePreferences } from '@/lib/preferences'
import { useCopy } from '@/i18n/useCopy'
import { usePendingCreatorFees, usePendingCreatorFeesByLaunchpad } from '@/hooks/useTokens'
import { useTx } from '@/hooks/useTx'

const pill = 'flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors'

export function Header() {
  const { address, isConnected } = useAccount()
  const location = useLocation()
  const copy = useCopy()
  const { theme, setTheme } = usePreferences()
  const queryClient = useQueryClient()
  const { data: balance } = useBalance({
    address,
    chainId: QMS_CHAIN_ID,
    query: { enabled: isConnected, refetchInterval: 5_000 },
  })
  const { data: pending } = usePendingCreatorFees()
  const { data: byLaunchpad } = usePendingCreatorFeesByLaunchpad()
  const { send, busy } = useTx()

  const query = new URLSearchParams(location.search).get('q') ?? ''
  const onSearch = (value: string) => {
    if (location.path !== '/') navigate(value ? `/?q=${encodeURIComponent(value)}` : '/')
    else setQueryParam('q', value || undefined)
  }

  const claim = async () => {
    // Each launchpad holds its own pending fees: claim from the first one that owes this wallet.
    const target = byLaunchpad?.find((entry) => entry.amount > 0n)?.launchpad
    if (!target || !address) return
    try {
      const receipt = await send({
        to: target,
        data: encodeFunctionData({ abi: launchpadAbi, functionName: 'claimCreatorFees', args: [address] }),
      })
      toast.success('Creator fees claimed', {
        action: { label: 'View', onClick: () => window.open(explorerTx(receipt.transactionHash), '_blank', 'noopener') },
      })
      await queryClient.invalidateQueries({ queryKey: ['pending-fees-by-launchpad'] })
    } catch (error) {
      if (!isUserCancel(error)) toast.error(parseTxError(error))
    }
  }

  const aboutActive = location.path === '/about'
  const createActive = location.path === '/create'
  const docsActive = location.path === '/docs' || location.path.startsWith('/docs/')
  const qwapActive = location.path === '/qwap' || location.path.startsWith('/qwap/')
  const dashboardActive = location.path === '/profile' || location.path === '/dashboard'
  const exploreActive = !aboutActive && !createActive && !docsActive && !qwapActive && !dashboardActive

  const items = [
    { key: 'about', label: copy.nav.about, active: aboutActive, to: '/about' },
    { key: 'explore', label: copy.nav.explore, active: exploreActive, to: '/' },
    { key: 'create', label: copy.nav.create, active: createActive, to: '/create' },
    { key: 'qwap', label: copy.nav.qwap, active: qwapActive, to: '/qwap' },
    { key: 'profile', label: copy.nav.profile, active: dashboardActive, to: '/profile' },
    { key: 'docs', label: copy.nav.docs, active: docsActive, to: '/docs' },
  ]

  const tabClass = (active: boolean) =>
    `relative flex h-full items-center px-3.5 text-sm font-semibold transition-colors ${active ? '' : 'hover:opacity-100 opacity-80'}`

  return (
    <header className="sticky top-0 z-30 backdrop-blur-xl" style={{ background: 'var(--header-bg)' }}>
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4">
        <Link to="/" className="mr-2 flex shrink-0 items-center" aria-label="QMS PAD home">
          <BrandLogo />
        </Link>

        <nav aria-label="Primary" className="hidden h-full items-stretch md:flex">
          {items.map((item) => (
            <Link key={item.key} to={item.to} className={tabClass(item.active)} style={{ color: item.active ? 'var(--ink)' : 'var(--muted)' }} aria-current={item.active ? 'page' : undefined}>
              {item.label}
              {item.active && <Marker id="desktop" />}
            </Link>
          ))}
        </nav>

        <div className="flex-1" />

        <label className="hidden min-h-10 w-64 items-center gap-2 rounded-xl px-3 lg:flex xl:w-72" style={{ background: 'rgb(var(--tint) / 0.06)', border: '1px solid var(--border)' }}>
          <Search className="size-4 shrink-0" style={{ color: 'var(--subtle)' }} />
          <input
            value={query}
            onChange={(event) => onSearch(event.target.value)}
            placeholder={copy.nav.search}
            aria-label={copy.nav.search}
            className="w-full bg-transparent text-sm outline-none"
          />
        </label>

        {pending != null && pending > 0n && (
          <button
            onClick={() => void claim()}
            disabled={busy}
            className={`${pill} disabled:opacity-50`}
            style={{ background: 'rgba(0,229,176,0.14)', color: 'var(--success)' }}
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {copy.nav.claim} {formatQms(pending)} QMS
          </button>
        )}

        <div className="hidden 2xl:block">
          <FinalityBadge />
        </div>

        <a
          href={QMS_FAUCET_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={`${pill} hidden sm:flex`}
          style={{ color: 'var(--accent-hover)', border: '1px solid rgba(240,221,72,0.45)', background: 'var(--accent-soft)' }}
        >
          <Flame className="size-3.5" /> {copy.nav.faucet}
        </a>

        {isConnected && balance && (
          <div className={`${pill} hidden xl:flex tabular-nums`} style={{ border: '1px solid var(--border)', color: 'var(--ink-2)' }} title="Native QMS balance">
            {formatQms(balance.value, 3)} QMS
          </div>
        )}

        <button
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          className="flex size-10 items-center justify-center rounded-xl"
          style={{ border: '1px solid var(--border)', color: 'var(--ink-2)' }}
          aria-label={copy.nav.theme}
        >
          {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>

        <ConnectKitButton.Custom>
          {({ isConnected: connected, show, address: connectedAddress }) => (
            <button
              onClick={show}
              className="flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-transform hover:scale-[1.03] active:scale-[0.98]"
              style={{ background: 'var(--accent)', color: 'var(--on-accent)', boxShadow: '0 6px 24px -6px rgba(240,221,72,0.75)' }}
            >
              <Wallet className="size-4" />
              <span className="hidden sm:inline">{connected && connectedAddress ? shortAddress(connectedAddress) : copy.nav.connect}</span>
            </button>
          )}
        </ConnectKitButton.Custom>
      </div>

      <nav aria-label="Primary (mobile)" className="flex h-11 items-stretch gap-1 overflow-x-auto px-3 md:hidden">
        {items.map((item) => (
          <Link key={item.key} to={item.to} className={tabClass(item.active)} style={{ color: item.active ? 'var(--ink)' : 'var(--muted)' }}>
            {item.label}
            {item.active && <Marker id="mobile" />}
          </Link>
        ))}
        <a href={QMS_FAUCET_URL} target="_blank" rel="noopener noreferrer" className={tabClass(false)} style={{ color: 'var(--accent-hover)' }}>
          {copy.nav.faucet}
        </a>
      </nav>

      <div className="header-line pointer-events-none absolute inset-x-0 bottom-0 h-px" />
    </header>
  )
}

/** Glowing tab marker that slides between active tabs. */
function Marker({ id }: { id: string }) {
  return (
    <motion.span
      layoutId={`nav-marker-${id}`}
      className="nav-marker absolute bottom-0 left-1/2 h-[3px] w-6 -translate-x-1/2 rounded-t-full"
      style={{ background: 'var(--accent)' }}
      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
    />
  )
}
