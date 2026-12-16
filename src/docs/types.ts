/**
 * Documentation content model. Text supports **bold**, `code` and [label](href) inline, and the
 * placeholders {target}, {fee}, {launchpad}, {router}, which are filled from the live contract.
 */
export type DocBlock =
  | { t: 'p'; text: string }
  | { t: 'h2'; text: string }
  | { t: 'h3'; text: string }
  | { t: 'ul'; items: string[] }
  | { t: 'ol'; items: string[] }
  | { t: 'callout'; text: string; tone?: 'info' | 'warn' }
  | { t: 'code'; code: string }
  | { t: 'table'; head: string[]; rows: string[][] }

export interface DocPage {
  slug: string
  title: string
  group: string
  summary: string
  blocks: DocBlock[]
}

export const slugify = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
