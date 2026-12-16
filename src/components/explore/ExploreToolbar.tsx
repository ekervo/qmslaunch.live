import { BadgeCheck, LayoutGrid, List, Search } from 'lucide-react'

export type ExploreTab = 'marketCap' | 'new' | 'active' | 'near' | 'graduated'
export type ViewMode = 'list' | 'grid'

const TABS: Array<{ id: ExploreTab; label: string }> = [
  { id: 'marketCap', label: 'Market cap' },
  { id: 'new', label: 'New' },
  { id: 'active', label: 'Active' },
  { id: 'near', label: 'Near graduation' },
  { id: 'graduated', label: 'Graduated' },
]

interface ExploreToolbarProps {
  tab: ExploreTab | undefined
  onTab: (tab: ExploreTab) => void
  withLinks: boolean
  onWithLinks: (value: boolean) => void
  query: string
  onQuery: (value: string) => void
  view: ViewMode
  onView: (view: ViewMode) => void
}

/** Tabs, "has links" toggle, search and list/grid switch above the launches. */
export function ExploreToolbar({ tab, onTab, withLinks, onWithLinks, query, onQuery, view, onView }: ExploreToolbarProps) {
  const pill = (active: boolean) => ({
    background: active ? 'var(--surface-strong)' : 'transparent',
    color: active ? 'var(--ink)' : 'var(--subtle)',
    boxShadow: active ? 'inset 0 0 0 1px var(--border)' : 'none',
  })
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-3xl p-2 glass-card">
      <div role="tablist" aria-label="Sort launches" className="flex flex-wrap gap-1 rounded-2xl p-1 glass-inner">
        {TABS.map((item) => (
          <button
            key={item.id}
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => onTab(item.id)}
            className="min-h-10 rounded-xl px-4 text-sm font-semibold"
            style={pill(tab === item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => onWithLinks(!withLinks)}
          aria-pressed={withLinks}
          className="flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold"
          style={{ ...pill(withLinks), border: '1px solid var(--border)' }}
          title="Only show tokens whose creator added a website, X or Telegram link"
        >
          <BadgeCheck className="size-4" style={{ color: withLinks ? 'var(--accent-text)' : 'var(--subtle)' }} />
          Has links
        </button>

        <label className="flex min-h-11 w-full items-center gap-2 rounded-full px-4 sm:w-64" style={{ border: '1px solid var(--border)' }}>
          <Search className="size-4 shrink-0" style={{ color: 'var(--subtle)' }} />
          <span className="sr-only">Search launches</span>
          <input
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="Search name, ticker, address"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
        </label>

        <div role="group" aria-label="View" className="flex gap-1 rounded-full p-1 glass-inner">
          <button onClick={() => onView('list')} aria-pressed={view === 'list'} aria-label="List view" className="flex size-9 items-center justify-center rounded-full" style={pill(view === 'list')}>
            <List className="size-4" />
          </button>
          <button onClick={() => onView('grid')} aria-pressed={view === 'grid'} aria-label="Grid view" className="flex size-9 items-center justify-center rounded-full" style={pill(view === 'grid')}>
            <LayoutGrid className="size-4" />
          </button>
        </div>
      </div>
    </div>
  )
}
