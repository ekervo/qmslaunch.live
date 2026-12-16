import './tracing'
import './console-capture'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { WagmiProvider } from 'wagmi'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConnectKitProvider } from 'connectkit'
import { Toaster } from 'sonner'
import { config } from './config'
import App from './App'
import { PreferencesProvider, usePreferences } from './lib/preferences'
import './index.css'

const queryClient = new QueryClient()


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

