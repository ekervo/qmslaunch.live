import { creators } from './creators'
import { developers } from './developers'
import { gettingStarted } from './gettingStarted'
import { mechanics } from './mechanics'
import { reference } from './reference'
import type { DocPage } from './types'

/** Reading order of the documentation. */
export const DOC_PAGES: DocPage[] = [...gettingStarted, ...mechanics, ...creators, ...developers, ...reference]

export const DOC_GROUPS: Array<{ title: string; pages: DocPage[] }> = Array.from(new Set(DOC_PAGES.map((page) => page.group))).map((title) => ({
  title,
  pages: DOC_PAGES.filter((page) => page.group === title),
}))

export function findDoc(slug: string | undefined): DocPage | undefined {
  return DOC_PAGES.find((page) => page.slug === (slug ?? 'overview'))
}
