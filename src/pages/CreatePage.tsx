import { useRef, useState, type ReactNode } from 'react'
import { useAccount } from 'wagmi'
import { useQueryClient } from '@tanstack/react-query'
import { encodeFunctionData, parseEventLogs } from 'viem'
import { ConnectKitButton } from 'connectkit'
import { toast } from 'sonner'
import { ImagePlus, Loader2, X as XIcon } from 'lucide-react'
import { AiGenerateBar } from '@/components/create/AiGenerateBar'
import { TokenAvatar } from '@/components/TokenAvatar'
import { QuantumBackground } from '@/components/QuantumBackground'
import { useLaunchParams } from '@/hooks/useTokens'
import { useTx } from '@/hooks/useTx'
import { PRIMARY_LAUNCHPAD, LAUNCHPAD_V2_ADDRESS, QMS_CHAIN_ID, explorerTx } from '@/lib/chain'
import { isUserCancel, parseTxError } from '@/lib/errors'
import { formatCompact, formatQms } from '@/lib/format'
import { launchpadAbi } from '@/lib/launchpadAbi'
import { MAX_DESCRIPTION, MAX_NAME, MAX_TICKER, encodeMetadata, fileToLogo, normalizeLink } from '@/lib/metadata'
import { navigate } from '@/lib/router'

const inputClass = 'mt-1.5 w-full rounded-xl px-3.5 py-3 text-sm outline-none transition-colors focus:border-[var(--accent)]'
const inputStyle = { background: 'rgb(var(--tint) / 0.05)', border: '1px solid var(--border)', color: 'var(--ink)' }

function Field({ label, hint, counter, children, error }: { label: string; hint?: string; counter?: string; children: ReactNode; error?: string }) {
  return (
    <label className="block">
      <div className="flex items-baseline justify-between gap-2 text-sm font-semibold">
        <span>
          {label} {hint && <span className="font-normal" style={{ color: 'var(--subtle)' }}>({hint})</span>}
        </span>
        {counter && <span className="text-xs font-normal tabular-nums" style={{ color: 'var(--subtle)' }}>{counter}</span>}
      </div>
      {children}
      {error && <div className="mt-1 text-xs" style={{ color: 'var(--danger)' }}>{error}</div>}
    </label>
  )
}

export function CreatePage() {
  const { isConnected, chainId } = useAccount()
  const queryClient = useQueryClient()
  const { data: params } = useLaunchParams()
  const { send, phase, busy } = useTx()
  const fileInput = useRef<HTMLInputElement>(null)
  const [logo, setLogo] = useState<string | undefined>()
  const [logoError, setLogoError] = useState<string | undefined>()
  const [name, setName] = useState('')
  const [ticker, setTicker] = useState('')
  const [description, setDescription] = useState('')
  const [x, setX] = useState('')
  const [telegram, setTelegram] = useState('')
  const [website, setWebsite] = useState('')

  const trimmedName = name.trim()
  const linkErrors = {
    x: x.trim() && !normalizeLink('x', x) ? 'Use a handle like @name or an x.com link.' : undefined,
    telegram: telegram.trim() && !normalizeLink('telegram', telegram) ? 'Use t.me/yourgroup.' : undefined,
    website: website.trim() && !normalizeLink('website', website) ? 'Use a full link like https://example.com.' : undefined,
  }
  const identityValid = trimmedName.length > 0 && ticker.length > 0 && !linkErrors.x && !linkErrors.telegram && !linkErrors.website
  const metadata = encodeMetadata({ description, image: logo, x, telegram, website })
  const metadataBytes = new TextEncoder().encode(metadata).length

  const target = params ? Number(params.graduationTarget) / 1e18 : undefined

  const pickLogo = async (file: File | undefined) => {
    if (!file) return
    try {
      setLogoError(undefined)
      setLogo(await fileToLogo(file))
    } catch (error) {
      setLogoError(error instanceof Error ? error.message : 'Could not use this image.')
    }
  }

  const launch = async () => {
    const launchpad = PRIMARY_LAUNCHPAD
    if (!launchpad || !params || !identityValid) return
    try {
      const receipt = await send({
        to: launchpad,
        value: params.creationFee,
        data:
          metadata === ''
            ? encodeFunctionData({ abi: launchpadAbi, functionName: 'createToken', args: [trimmedName, ticker] })
            : encodeFunctionData({ abi: launchpadAbi, functionName: 'createTokenWithMetadata', args: [trimmedName, ticker, metadata] }),
      })
      const created = parseEventLogs({ abi: launchpadAbi, logs: receipt.logs, eventName: 'TokenCreated' }).find(
        (log) => log.address.toLowerCase() === launchpad.toLowerCase(),
      )
      toast.success(`${ticker} launched`, {
        action: { label: 'View tx', onClick: () => window.open(explorerTx(receipt.transactionHash), '_blank', 'noopener') },
      })
      await queryClient.invalidateQueries()
      navigate(created ? `/token/${created.args.token}` : '/')
    } catch (error) {
      if (!isUserCancel(error)) toast.error(parseTxError(error))
    }
  }

  const buttonLabel = () => {
    if (phase === 'switching') return 'Switching network...'
    if (phase === 'signing') return 'Confirm in wallet...'
    if (phase === 'confirming') return 'Confirming on QMS...'
    if (!PRIMARY_LAUNCHPAD) return 'Launchpad not configured'
    if (!params) return 'Loading fee...'
    if (isConnected && chainId !== QMS_CHAIN_ID) return 'Switch network and launch'
    return `Launch token for ${formatQms(params.creationFee)} QMS`
  }

  return (
    <main className="relative isolate mx-auto max-w-7xl px-4 pb-24 pt-10">
      <QuantumBackground />
      <h1 className="display text-4xl font-bold sm:text-5xl">Create token</h1>
      <p className="mt-2 max-w-xl text-pretty" style={{ color: 'var(--muted)' }}>
        Launch on a bonding curve in one transaction. No presale, no whitelist.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_340px]">
        <section className="glass-card rounded-3xl p-5 sm:p-6" aria-label="Create token form">
          <AiGenerateBar
            onApply={(idea) => {
              setName(idea.name.slice(0, MAX_NAME))
              setTicker(idea.symbol.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MAX_TICKER))
              setDescription(idea.description.slice(0, MAX_DESCRIPTION))
            }}
          />

          <div className="space-y-9">
            <section aria-labelledby="details-title">
              <h2 id="details-title" className="display text-xl">Token details</h2>
              <div className="mt-4 space-y-5">
              <div>
                <div className="text-sm font-semibold">Logo <span className="font-normal" style={{ color: 'var(--subtle)' }}>(optional)</span></div>
                <div className="mt-1.5 flex items-center gap-4 rounded-2xl p-4" style={{ border: '1px dashed var(--border)' }}>
                  <button
                    onClick={() => fileInput.current?.click()}
                    className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl"
                    style={{ background: 'rgb(var(--tint) / 0.06)' }}
                    aria-label="Upload logo"
                  >
                    {logo ? <img src={logo} alt="Logo preview" className="size-full object-cover" /> : <ImagePlus className="size-6" style={{ color: 'var(--subtle)' }} />}
                  </button>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">Upload a square image</div>
                    <p className="mt-0.5 text-xs text-pretty" style={{ color: 'var(--subtle)' }}>
                      PNG, JPG, WEBP or GIF, max 2 MB. It is resized to 128 px and saved in the launch transaction.
                    </p>
                    <div className="mt-2 flex gap-2">
                      <button onClick={() => fileInput.current?.click()} className="min-h-9 rounded-lg px-3 text-xs font-semibold" style={{ background: 'rgb(var(--tint) / 0.1)' }}>
                        Choose file
                      </button>
                      {logo && (
                        <button onClick={() => setLogo(undefined)} className="flex min-h-9 items-center gap-1 rounded-lg px-3 text-xs font-semibold" style={{ color: 'var(--danger)' }}>
                          <XIcon className="size-3" /> Remove
                        </button>
                      )}
                    </div>
                    {logoError && <div className="mt-1 text-xs" style={{ color: 'var(--danger)' }}>{logoError}</div>}
                  </div>
                  <input
                    ref={fileInput}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="sr-only"
                    onChange={(event) => {
                      void pickLogo(event.target.files?.[0])
                      event.target.value = ''
                    }}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
                <Field label="Name" counter={`${name.length}/${MAX_NAME}`}>
                  <input value={name} maxLength={MAX_NAME} onChange={(event) => setName(event.target.value)} placeholder="e.g. Moon Cat" className={inputClass} style={inputStyle} />
                </Field>
                <Field label="Ticker" counter={`${ticker.length}/${MAX_TICKER}`}>
                  <input
                    value={ticker}
                    maxLength={MAX_TICKER}
                    onChange={(event) => setTicker(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                    placeholder="MCAT"
                    className={`${inputClass} mono`}
                    style={inputStyle}
                  />
                </Field>
              </div>

              <Field label="Description" counter={`${description.length}/${MAX_DESCRIPTION}`}>
                <textarea
                  value={description}
                  maxLength={MAX_DESCRIPTION}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={4}
                  placeholder="What is this token about?"
                  className={`${inputClass} resize-y`}
                  style={inputStyle}
                />
              </Field>

              </div>
            </section>

            <section aria-labelledby="links-title">
              <h2 id="links-title" className="display text-xl">Links <span className="text-sm font-normal" style={{ color: 'var(--subtle)' }}>optional</span></h2>
              <div className="mt-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="X" hint="optional" error={linkErrors.x}>
                  <input value={x} onChange={(event) => setX(event.target.value)} placeholder="@handle" className={inputClass} style={inputStyle} />
                </Field>
                <Field label="Telegram" hint="optional" error={linkErrors.telegram}>
                  <input value={telegram} onChange={(event) => setTelegram(event.target.value)} placeholder="t.me/group" className={inputClass} style={inputStyle} />
                </Field>
                <Field label="Website" hint="optional" error={linkErrors.website}>
                  <input value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="https://" className={inputClass} style={inputStyle} />
                </Field>
              </div>

              </div>
            </section>

            <section aria-labelledby="terms-title">
              <h2 id="terms-title" className="display text-xl">Launch terms</h2>
              <div className="mt-4 space-y-4">
              <dl className="divide-y rounded-2xl text-sm glass-inner" style={{ borderColor: 'var(--border)' }}>
                {[
                  ['Creation fee', params ? `${formatQms(params.creationFee)} QMS (one time)` : '...'],
                  ['Total supply', '1,000,000,000 (fixed)'],
                  ['Sold on the curve', '800,000,000'],
                  ['Reserved for DEX liquidity', LAUNCHPAD_V2_ADDRESS ? '200,000,000, pair created at graduation, LP locked in a vault' : '200,000,000, LP burned at graduation'],
                  ['Graduates to the router at', target ? `${formatCompact(target)} QMS raised` : '...'],
                  ['Starting market cap', target ? `about ${formatCompact(target * 0.3125)} QMS` : '...'],
                  ['Graduation market cap', target ? `about ${formatCompact(target * 5)} QMS` : '...'],
                  ['Trading fee', '10% falling 0.15% per second to 1% after 60s'],
                  ['Fee split', '70% creator / 30% platform'],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-4 px-4 py-3" style={{ borderColor: 'var(--border)' }}>
                    <dt style={{ color: 'var(--subtle)' }}>{label}</dt>
                    <dd className="text-right font-semibold tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-pretty" style={{ color: 'var(--subtle)' }}>
                {metadataBytes > 0 ? `Your description, links and logo (${(metadataBytes / 1024).toFixed(1)} KB) are saved in the launch transaction. ` : ''}
                Name and ticker cannot be changed after launch.
              </p>
              </div>
            </section>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs" style={{ color: 'var(--subtle)' }} aria-live="polite">
                {identityValid ? '' : 'Add a name and a ticker to launch.'}
              </p>
                {isConnected ? (
                  <button
                    onClick={() => void launch()}
                    disabled={busy || !PRIMARY_LAUNCHPAD || !params || !identityValid}
                    className="flex min-h-12 items-center gap-2 rounded-2xl px-8 text-sm font-semibold transition-transform hover:scale-[1.03] disabled:cursor-not-allowed disabled:opacity-40"
                    style={{ background: 'var(--accent)', color: 'var(--on-accent)', boxShadow: '0 8px 24px -8px rgba(240,221,72,0.8)' }}
                  >
                    {busy && <Loader2 className="size-4 animate-spin" />}
                    {buttonLabel()}
                  </button>
                ) : (
                  <ConnectKitButton.Custom>
                    {({ show }) => (
                      <button onClick={show} className="min-h-12 rounded-2xl px-8 text-sm font-semibold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
                        Connect wallet to launch
                      </button>
                    )}
                  </ConnectKitButton.Custom>
                )}
            </div>
          </div>
        </section>

        <aside aria-label="Preview">
          <div className="label-caps mb-3">On the board</div>
          <div className="glass-card rounded-3xl p-4">
            <div className="flex items-center gap-3">
              <TokenAvatar address="0x0000000000000000000000000000000000000001" symbol={ticker || 'TI'} image={logo} size={56} />
              <div className="min-w-0">
                <div className="display truncate text-lg font-bold">{trimmedName || 'Your token'}</div>
                <div className="mono text-xs" style={{ color: 'var(--subtle)' }}>{ticker ? `$${ticker}` : '$TICKER'}</div>
              </div>
            </div>
            <p className="mt-3 line-clamp-3 break-words text-sm" style={{ color: description ? 'var(--muted)' : 'var(--subtle)' }}>
              {description || 'Your description will appear here.'}
            </p>
            <div className="mt-4 flex items-end justify-between">
              <div>
                <div className="label-caps">Market cap</div>
                <div className="mt-0.5 font-semibold tabular-nums">{target ? `${formatCompact(target * 0.3125)} QMS` : '-'}</div>
              </div>
              <div className="text-right">
                <div className="label-caps">Creator share</div>
                <div className="mt-0.5 font-semibold">70%</div>
              </div>
            </div>
            <div className="mt-3 h-1.5 rounded-full" style={{ background: 'rgb(var(--tint) / 0.1)' }} />
          </div>
          <ul className="mt-4 space-y-2 text-xs text-pretty" style={{ color: 'var(--subtle)' }}>
            <li>The logo, description and links are stored in the launch transaction logs on QMS. There is no server.</li>
            <li>Name and ticker cannot be changed after launch.</li>
            <li>Testnet only. Tokens have no real value.</li>
          </ul>
        </aside>
      </div>
    </main>
  )
}
