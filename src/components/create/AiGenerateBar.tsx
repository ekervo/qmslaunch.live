import { useState } from 'react'
import { Loader2, Sparkles, TriangleAlert } from 'lucide-react'

export interface TokenIdea {
  name: string
  symbol: string
  description: string
  tags: string[]
}

interface GenerateResponse extends TokenIdea {
  isDuplicate: boolean
  duplicateCheck: 'complete' | 'partial'
  source: 'deepseek' | 'openrouter' | 'local'
}

interface AiGenerateBarProps {
  onApply: (idea: TokenIdea) => void
}

const SOURCE_LABEL: Record<GenerateResponse['source'], string> = {
  deepseek: 'DeepSeek',
  openrouter: 'OpenRouter',
  local: 'Built-in suggestion (no AI key configured)',
}

async function requestIdea(prompt: string): Promise<GenerateResponse> {
  const response = await fetch('/api/ai/generate-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
  })
  const text = await response.text()
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('The AI service is not available on this deployment.')
  }
  const record = data as Partial<GenerateResponse> & { message?: string }
  if (!response.ok) throw new Error(record.message ?? 'The AI service could not answer. Try again.')
  if (typeof record.name !== 'string' || typeof record.symbol !== 'string') throw new Error('The AI service sent an unexpected answer.')
  return record as GenerateResponse
}

/** A one-line prompt bar that fills the name, ticker and description of the create form. */
export function AiGenerateBar({ onApply }: AiGenerateBarProps) {
  const [prompt, setPrompt] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const [result, setResult] = useState<GenerateResponse | undefined>()

  const generate = async () => {
    const idea = prompt.trim()
    if (idea.length < 3 || loading) return
    setLoading(true)
    setError(undefined)
    try {
      const generated = await requestIdea(idea)
      setResult(generated)
      onApply({ name: generated.name, symbol: generated.symbol, description: generated.description, tags: generated.tags })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not generate an idea.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mb-8 rounded-2xl p-3" style={{ background: 'var(--accent-soft)', border: '1px solid rgba(240,221,72,0.35)' }}>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault()
          void generate()
        }}
      >
        <label className="sr-only" htmlFor="ai-prompt">Describe your token idea</label>
        <div className="flex min-h-12 flex-1 items-center gap-2 rounded-xl px-3" style={{ background: 'var(--surface-strong)', border: '1px solid var(--border)' }}>
          <Sparkles className="size-4 shrink-0" style={{ color: 'var(--accent-text)' }} aria-hidden="true" />
          <input
            id="ai-prompt"
            value={prompt}
            maxLength={300}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder="Describe your idea, e.g. a sleepy moon cat that loves tacos"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
            style={{ color: 'var(--ink)' }}
          />
        </div>
        <button
          type="submit"
          disabled={loading || prompt.trim().length < 3}
          className="flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold transition-transform hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-50"
          style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
        >
          {loading ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
          {loading ? 'Thinking...' : 'Generate with AI'}
        </button>
      </form>

      <div aria-live="polite">
        {error && (
          <p className="mt-2 flex items-center gap-2 px-1 text-xs" style={{ color: 'var(--danger)' }}>
            <TriangleAlert className="size-3.5 shrink-0" /> {error}
          </p>
        )}
        {result && !error && (
          <div className="mt-3 space-y-2 px-1 text-xs" style={{ color: 'var(--muted)' }}>
            {result.isDuplicate && (
              <p className="flex items-center gap-2 font-semibold" style={{ color: 'var(--danger)' }}>
                <TriangleAlert className="size-3.5 shrink-0" /> The ticker ${result.symbol} is already used by another launch. Edit it below or generate again.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              {result.tags.map((tag) => (
                <span key={tag} className="rounded-full px-2.5 py-1 font-semibold" style={{ background: 'rgb(var(--tint) / 0.08)', color: 'var(--ink-2)' }}>
                  #{tag}
                </span>
              ))}
            </div>
            <p style={{ color: 'var(--subtle)' }}>
              Filled in below, edit anything before you launch. Source: {SOURCE_LABEL[result.source]}.
              {result.duplicateCheck === 'partial' ? ' Ticker uniqueness could not be fully checked.' : ''}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
