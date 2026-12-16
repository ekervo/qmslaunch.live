import { useCallback } from 'react'
import { isAddress, type Address } from 'viem'
import { Header } from '@/components/Header'
import { ChainGuard } from '@/components/ChainGuard'
import { AboutPage } from '@/pages/AboutPage'
import { ProfilePage } from '@/pages/ProfilePage'
import { CreatePage } from '@/pages/CreatePage'
import { DocsPage } from '@/pages/DocsPage'
import { ExplorePage } from '@/pages/ExplorePage'
import { QwapPage } from '@/pages/QwapPage'
import { TokenPage } from '@/pages/TokenPage'
import { navigate, useLocation } from '@/lib/router'

export default function App() {
  const location = useLocation()
  const openToken = useCallback((token: Address) => navigate(`/token/${token}`), [])

  const tokenMatch = /^\/token\/(0x[0-9a-fA-F]{40})$/.exec(location.path)
  const tokenAddress = tokenMatch && isAddress(tokenMatch[1]) ? tokenMatch[1] : undefined

  const qwapMatch = /^\/qwap(?:\/(0x[0-9a-fA-F]{40}))?$/.exec(location.path)
  const qwapToken = qwapMatch?.[1] && isAddress(qwapMatch[1]) ? qwapMatch[1] : undefined
  const isDocs = location.path === '/docs' || location.path.startsWith('/docs/')

  return (
    <div className="min-h-dvh">
      <Header />
      <ChainGuard />
      {location.path === '/about' ? (
        <AboutPage />
      ) : location.path === '/create' ? (
        <CreatePage />
      ) : location.path === '/profile' || location.path === '/dashboard' ? (
        <ProfilePage />
      ) : isDocs ? (
        <DocsPage />
      ) : qwapMatch ? (
        <QwapPage selected={qwapToken} />
      ) : tokenAddress ? (
        <TokenPage key={tokenAddress} token={tokenAddress} />
      ) : (
        <ExplorePage onOpen={openToken} />
      )}
    </div>
  )
}
