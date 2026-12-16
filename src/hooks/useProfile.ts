import { useCallback, useSyncExternalStore } from 'react'

const EVENT = 'qms-pad-profile'
export const PROFILE_NAME_MAX = 24

const storageKey = (address: string) => `qms-pad:profile:${address.toLowerCase()}`

function subscribe(callback: () => void) {
  window.addEventListener('storage', callback)
  window.addEventListener(EVENT, callback)
  return () => {
    window.removeEventListener('storage', callback)
    window.removeEventListener(EVENT, callback)
  }
}

/** A display name stored in this browser only (no server, nothing onchain). */
export function useProfileName(address: string | undefined) {
  const name = useSyncExternalStore(
    subscribe,
    () => (address ? (window.localStorage.getItem(storageKey(address)) ?? '') : ''),
    () => '',
  )

  const setName = useCallback(
    (value: string) => {
      if (!address) return
      const clean = value.replace(/\s+/g, ' ').trim().slice(0, PROFILE_NAME_MAX)
      if (clean === '') window.localStorage.removeItem(storageKey(address))
      else window.localStorage.setItem(storageKey(address), clean)
      window.dispatchEvent(new Event(EVENT))
    },
    [address],
  )

  return { name, setName }
}
