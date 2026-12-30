import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Info, TriangleAlert } from 'lucide-react'
import { useReadContract } from 'wagmi'
import { DOC_GROUPS, DOC_PAGES, findDoc } from '@/docs'
import { fill, renderInline, type DocContext } from '@/docs/render'
import { slugify, type DocBlock } from '@/docs/types'
import { BrandLogo } from '@/components/BrandLogo'
import { useDisplayParams } from '@/components/about/useDisplayParams'
import { DEX_FACTORY_V2_ADDRESS, DEX_ROUTER_V2_ADDRESS, LAUNCHPAD_ADDRESS, LAUNCHPAD_V2_ADDRESS, LP_VAULT_ADDRESS, PROFILES_ADDRESS, QMS_CHAIN_ID, QMS_FACTORY_V2_ADDRESS, QWAP_ROUTER_ADDRESS, WQMS_ADDRESS } from '@/lib/chain'
import { launchpadV2ExtraAbi } from '@/lib/dexV2Abi'
import { formatCompact } from '@/lib/format'
import { EXT_QWAP_FACTORY, EXT_QWAP_ROUTER, EXT_WQMS, getAsset } from '@/lib/qwap'
import { Link, useLocation } from '@/lib/router'

function useDocContext(): DocContext {
  // The V2 vault is fixed at deployment: read it from the contract when its env variable is not set.
  const { data: vaultOnChain } = useReadContract({
    address: LAUNCHPAD_V2_ADDRESS,
    abi: launchpadV2ExtraAbi,
    functionName: 'lpVault',
    chainId: QMS_CHAIN_ID,
    query: { enabled: Boolean(LAUNCHPAD_V2_ADDRESS && !LP_VAULT_ADDRESS), staleTime: Infinity },
  })
  const { targetText, feeText, targetNumber } = useDisplayParams()
  return {
    target: targetText,
    fee: feeText,
    launchpad: LAUNCHPAD_ADDRESS ?? 'not deployed yet',
    launchpadV2: LAUNCHPAD_V2_ADDRESS ?? 'not deployed yet',
    lpVault: LP_VAULT_ADDRESS ?? vaultOnChain ?? 'not deployed yet',
    extRouter: EXT_QWAP_ROUTER,
    extFactory: EXT_QWAP_FACTORY,
    extWqms: EXT_WQMS,
    usdc: getAsset('USDC').address ?? '',
    usdt: getAsset('USDT').address ?? '',
    weth: getAsset('WETH').address ?? '',
    wbtc: getAsset('WBTC').address ?? '',
    profiles: PROFILES_ADDRESS ?? 'not deployed yet',
    router: QWAP_ROUTER_ADDRESS ?? 'not set yet',
    factory: QMS_FACTORY_V2_ADDRESS,
    dexRouter: DEX_ROUTER_V2_ADDRESS ?? 'not deployed yet',
    dexFactory: DEX_FACTORY_V2_ADDRESS ?? 'not deployed yet',
    wqms: WQMS_ADDRESS,
    origin: window.location.origin,
    startCap: formatCompact(targetNumber * 0.3125),
    gradCap: formatCompact(targetNumber * 5),
  }
}

function Banner() {
  return (
    <div
      className="relative mb-8 flex h-44 items-center justify-end overflow-hidden rounded-2xl px-8 sm:h-56"
      style={{ background: '#16121f', border: '1px solid var(--border)' }}
    >
      <div
        className="absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)',
          backgroundSize: '36px 36px',
        }}
      />
      <div className="absolute -right-10 top-1/2 size-72 -translate-y-1/2 rounded-full" style={{ background: 'radial-gradient(circle, rgba(240,221,72,0.5), transparent 65%)' }} />
      <div className="relative flex items-center gap-4">
        <BrandLogo size="lg" />
      </div>
    </div>
  )
}

function Block({ block, context }: { block: DocBlock; context: DocContext }) {
  switch (block.t) {
    case 'p':
      return <p className="mb-4 leading-7 text-pretty" style={{ color: 'var(--muted)' }}>{renderInline(block.text, context)}</p>
    case 'h2':
      return <h2 id={slugify(block.text)} className="display mb-3 mt-10 scroll-mt-24 text-2xl font-bold">{block.text}</h2>
    case 'h3':
      return <h3 className="display mb-2 mt-6 text-lg font-bold">{block.text}</h3>
    case 'ul':
      return (
        <ul className="mb-4 list-disc space-y-1.5 pl-6 leading-7" style={{ color: 'var(--muted)' }}>
          {block.items.map((item) => <li key={item}>{renderInline(item, context)}</li>)}
        </ul>
      )
    case 'ol':
      return (
        <ol className="mb-4 list-decimal space-y-1.5 pl-6 leading-7" style={{ color: 'var(--muted)' }}>
          {block.items.map((item) => <li key={item}>{renderInline(item, context)}</li>)}
        </ol>
      )
    case 'code':
      return <pre className="mono mb-4 overflow-x-auto rounded-xl p-4 text-sm glass-inner">{fill(block.code, context)}</pre>
    case 'callout': {
      const warn = block.tone === 'warn'
      const Icon = warn ? TriangleAlert : Info
      return (
        <div
          className="mb-5 flex gap-3 rounded-r-xl p-4"
          style={{
            background: warn ? 'rgba(241,194,125,0.1)' : 'var(--accent-soft)',
            borderLeft: `3px solid ${warn ? 'var(--warn)' : 'var(--accent)'}`,
          }}
        >
          <Icon className="mt-1 size-4 shrink-0" style={{ color: warn ? 'var(--warn)' : 'var(--accent-hover)' }} />
          <p className="leading-7 text-pretty" style={{ color: 'var(--ink-2)' }}>{renderInline(block.text, context)}</p>
        </div>
      )
    }
    case 'table':
      return (
        <div className="mb-5 overflow-x-auto rounded-xl" style={{ border: '1px solid var(--border)' }}>
          <table className="w-full text-sm">
            <thead>
              <tr style={{ background: 'rgb(var(--tint) / 0.06)' }}>
                {block.head.map((cell) => <th key={cell} className="px-4 py-2.5 text-left font-semibold">{cell}</th>)}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row) => (
                <tr key={row.join('|')} style={{ borderTop: '1px solid var(--border)' }}>
                  {row.map((cell, index) => (
                    <td key={index} className="px-4 py-2.5 align-top break-words" style={{ color: index === 0 ? 'var(--ink-2)' : 'var(--muted)' }}>
                      {renderInline(cell, context)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
  }
}

export function DocsPage() {
  const location = useLocation()
  const slug = location.path.split('/')[2]
  const page = findDoc(slug) ?? findDoc('overview')
  const context = useDocContext()
  const [activeHeading, setActiveHeading] = useState<string | undefined>()

  const headings = useMemo(() => (page?.blocks ?? []).filter((block) => block.t === 'h2').map((block) => ({ text: block.text, id: slugify(block.text) })), [page])
  const index = DOC_PAGES.findIndex((entry) => entry.slug === page?.slug)
  const previous = index > 0 ? DOC_PAGES[index - 1] : undefined
  const next = index >= 0 && index < DOC_PAGES.length - 1 ? DOC_PAGES[index + 1] : undefined

  useEffect(() => {
    document.title = page ? `${page.title} · QMS PAD Docs` : 'QMS PAD Docs'
    window.scrollTo({ top: 0 })
  }, [page])

  useEffect(() => {
    if (headings.length === 0) return
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]) setActiveHeading(visible[0].target.id)
      },
      { rootMargin: '-90px 0px -65% 0px' },
    )
    for (const heading of headings) {
      const element = document.getElementById(heading.id)
      if (element) observer.observe(element)
    }
    return () => observer.disconnect()
  }, [headings])

  if (!page) return null

  const sidebar = (
    <nav aria-label="Documentation" className="space-y-6 text-sm">
      {DOC_GROUPS.map((group) => (
        <div key={group.title}>
          <div className="mb-2 font-semibold">{group.title}</div>
          <ul className="ml-1 space-y-0.5" style={{ borderLeft: '1px solid var(--border)' }}>
            {group.pages.map((entry) => {
              const active = entry.slug === page.slug
              return (
                <li key={entry.slug}>
                  <Link
                    to={entry.slug === 'overview' ? '/docs' : `/docs/${entry.slug}`}
                    aria-current={active ? 'page' : undefined}
                    className="-ml-px block border-l-2 py-1.5 pl-4 pr-2 transition-colors"
                    style={{ borderColor: active ? 'var(--accent)' : 'transparent', color: active ? 'var(--accent-hover)' : 'var(--subtle)', fontWeight: active ? 600 : 400 }}
                  >
                    {entry.title}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )

  return (
    <main className="mx-auto max-w-7xl px-4 pb-24 pt-8">
      <details className="glass-card mb-6 rounded-2xl p-4 lg:hidden">
        <summary className="cursor-pointer font-semibold">Documentation menu</summary>
        <div className="mt-4">{sidebar}</div>
      </details>

      <div className="grid gap-10 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_200px]">
        <aside className="hidden lg:block">
          <div className="sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto pb-6 pr-2">{sidebar}</div>
        </aside>

        <article className="min-w-0 max-w-3xl">
          <div className="label-caps mb-2">{page.group}</div>
          <h1 className="display mb-6 text-4xl font-bold sm:text-5xl">{page.title}</h1>
          {page.slug === 'overview' && <Banner />}
          {page.blocks.map((block, i) => <Block key={i} block={block} context={context} />)}

          <div className="mt-14 grid gap-3 sm:grid-cols-2">
            {previous ? (
              <Link to={previous.slug === 'overview' ? '/docs' : `/docs/${previous.slug}`} className="glass-card rounded-2xl p-4">
                <div className="flex items-center gap-1 text-xs" style={{ color: 'var(--subtle)' }}><ArrowLeft className="size-3" /> Previous</div>
                <div className="mt-1 font-semibold">{previous.title}</div>
              </Link>
            ) : <span />}
            {next && (
              <Link to={`/docs/${next.slug}`} className="glass-card rounded-2xl p-4 text-right">
                <div className="flex items-center justify-end gap-1 text-xs" style={{ color: 'var(--subtle)' }}>Next <ArrowRight className="size-3" /></div>
                <div className="mt-1 font-semibold">{next.title}</div>
              </Link>
            )}
          </div>
        </article>

        <aside className="hidden xl:block">
          {headings.length > 0 && (
            <nav aria-label="On this page" className="sticky top-24 text-sm">
              <div className="mono mb-3 text-[11px] uppercase tracking-[0.14em]" style={{ color: 'var(--subtle)' }}>On this page</div>
              <ul style={{ borderLeft: '1px solid var(--border)' }}>
                {headings.map((heading) => {
                  const active = (activeHeading ?? headings[0].id) === heading.id
                  return (
                    <li key={heading.id}>
                      <a
                        href={`#${heading.id}`}
                        onClick={(event) => {
                          event.preventDefault()
                          document.getElementById(heading.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                          setActiveHeading(heading.id)
                        }}
                        className="-ml-px block border-l-2 py-1.5 pl-3"
                        style={{ borderColor: active ? 'var(--accent)' : 'transparent', color: active ? 'var(--accent-hover)' : 'var(--subtle)' }}
                      >
                        {heading.text}
                      </a>
                    </li>
                  )
                })}
              </ul>
            </nav>
          )}
        </aside>
      </div>
    </main>
  )
}
