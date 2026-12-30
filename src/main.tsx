import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { WagmiProvider } from 'wagmi'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConnectKitProvider } from 'connectkit'
import { Toaster } from 'sonner'
import { config } from './config'
import { qmsTestnet, QMS_RPC_URL } from './lib/chain'
import App from './App'
import { PreferencesProvider, usePreferences } from './lib/preferences'
import './index.css'

const queryClient = new QueryClient()

// Optional local debugging helpers: loaded only by the dev server and only when the files exist on this machine.
if (import.meta.env.DEV) {
  const helpers = import.meta.glob<{ registerChain?: (chainId: number, rpcUrl: string) => void }>('./{tracing,console-capture}.ts')
  for (const load of Object.values(helpers)) void load().then((module) => module.registerChain?.(qmsTestnet.id, QMS_RPC_URL))
}


function ThemedProviders() {
  const { theme } = usePreferences()
  return (
    <ConnectKitProvider
      mode={theme}
      customTheme={{
        '--ck-font-family': "'IBM Plex Sans', sans-serif",
        '--ck-accent-color': '#f0dd48',
        '--ck-accent-text-color': '#22262d',
      }}
    >
      <App />
      <Toaster position="top-center" theme={theme} />
    </ConnectKitProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <PreferencesProvider>
          <ThemedProviders />
        </PreferencesProvider>
      </QueryClientProvider>
    </WagmiProvider>
  </StrictMode>,
)

