import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type Theme = 'dark' | 'light'
export type Currency = 'QMS' | 'USD'

interface Preferences {
  theme: Theme
  setTheme: (theme: Theme) => void
  /** How values are shown: in QMS, or as Estimated Testnet USD (see lib/usd.ts). */
  currency: Currency
  setCurrency: (currency: Currency) => void
}

const PreferencesContext = createContext<Preferences | undefined>(undefined)

function stored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = window.localStorage.getItem(key)
    return allowed.find((item) => item === value) ?? fallback
  } catch {
    return fallback
  }
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => stored('qms-theme', ['dark', 'light'], 'light'))
  const [currency, setCurrency] = useState<Currency>(() => stored('qms-currency', ['QMS', 'USD'], 'QMS'))

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    try {
      window.localStorage.setItem('qms-theme', theme)
    } catch {
      // Storage can be unavailable (private mode); the preference then lasts for the session only.
    }
  }, [theme])

  useEffect(() => {
    try {
      window.localStorage.setItem('qms-currency', currency)
    } catch {
      // see above
    }
  }, [currency])

  const value = useMemo(() => ({ theme, setTheme, currency, setCurrency }), [theme, currency])
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
}

export function usePreferences(): Preferences {
  const value = useContext(PreferencesContext)
  if (!value) throw new Error('usePreferences must be used inside PreferencesProvider')
  return value
}
