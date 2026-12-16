import { useState } from 'react'
import { Check, Pencil, X } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { encodeFunctionData } from 'viem'
import { toast } from 'sonner'
import { PROFILE_NAME_MAX, useProfileName } from '@/hooks/useProfile'
import { useProfileNames } from '@/hooks/useProfileNames'
import { useTx } from '@/hooks/useTx'
import { PROFILES_ADDRESS, explorerTx } from '@/lib/chain'
import { isUserCancel, parseTxError } from '@/lib/errors'
import { avatarHue, shortAddress } from '@/lib/format'
import { profilesAbi } from '@/lib/profilesAbi'

interface ProfileHeaderProps {
  address: string
}

export function ProfileHeader({ address }: ProfileHeaderProps) {
  const { setName: saveLocal } = useProfileName(address)
  const name = useProfileNames([address]).get(address.toLowerCase()) ?? ''
  const queryClient = useQueryClient()
  const { send, busy } = useTx()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const hue = avatarHue(address)
  const initials = (name || address.slice(2)).slice(0, 2).toUpperCase()

  const startEditing = () => {
    setDraft(name)
    setEditing(true)
  }
  const save = async () => {
    const clean = draft.replace(/\s+/g, ' ').trim().slice(0, PROFILE_NAME_MAX)
    if (!PROFILES_ADDRESS) {
      saveLocal(clean)
      setEditing(false)
      return
    }
    if (clean === name) {
      setEditing(false)
      return
    }
    try {
      const receipt = await send({
        to: PROFILES_ADDRESS,
        data: encodeFunctionData({ abi: profilesAbi, functionName: 'setName', args: [clean] }),
      })
      toast.success(clean === '' ? 'Profile name removed' : 'Profile name saved', {
        action: { label: 'View', onClick: () => window.open(explorerTx(receipt.transactionHash), '_blank', 'noopener') },
      })
      await queryClient.invalidateQueries({ queryKey: ['profile-names'] })
      setEditing(false)
    } catch (error) {
      if (!isUserCancel(error)) toast.error(parseTxError(error))
    }
  }

  return (
    <div className="mb-8 flex flex-wrap items-center gap-5">
      <div
        className="display flex size-20 shrink-0 items-center justify-center rounded-full text-2xl"
        style={{ background: `linear-gradient(145deg, hsl(${hue} 55% 52%), hsl(${(hue + 40) % 360} 45% 32%))`, color: '#f9faf3', border: '2px solid var(--border)' }}
        aria-hidden="true"
      >
        {initials}
      </div>
      <div className="min-w-0">
        <div className="text-xs font-semibold uppercase tracking-[0.1em]" style={{ color: 'var(--subtle)' }}>Profile</div>
        {editing ? (
          <form
            className="mt-1 flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            <label className="sr-only" htmlFor="profile-name">Profile name</label>
            <input
              id="profile-name"
              autoFocus
              value={draft}
              maxLength={PROFILE_NAME_MAX}
              placeholder="Your profile name"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setEditing(false)
              }}
              className="display min-h-12 w-64 max-w-full rounded-xl px-3 text-2xl outline-none"
              style={{ background: 'var(--surface-strong)', border: '1px solid var(--accent)', color: 'var(--ink)' }}
            />
            <button type="submit" disabled={busy} aria-label="Save name" className="flex size-11 items-center justify-center rounded-full" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
              <Check className="size-4" />
            </button>
            <button type="button" aria-label="Cancel" onClick={() => setEditing(false)} className="flex size-11 items-center justify-center rounded-full" style={{ border: '1px solid var(--border)' }}>
              <X className="size-4" />
            </button>
          </form>
        ) : (
          <div className="flex items-center gap-2">
            <h1 className="display truncate text-4xl font-bold sm:text-5xl">{name || 'Your profile'}</h1>
            <button
              onClick={startEditing}
              aria-label="Edit profile name"
              className="flex size-11 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--surface-strong)]"
              style={{ border: '1px solid var(--border)', color: 'var(--muted)' }}
            >
              <Pencil className="size-4" />
            </button>
          </div>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm" style={{ color: 'var(--muted)' }}>
          <span className="mono">{shortAddress(address)}</span>
          <span aria-hidden="true">·</span>
          <span>QMS Testnet 2</span>
          <span aria-hidden="true">·</span>
          <span className="text-xs" style={{ color: 'var(--subtle)' }}>{PROFILES_ADDRESS ? 'Public name. Saving sends a small transaction.' : 'Name is saved in this browser only'}</span>
        </div>
      </div>
    </div>
  )
}
