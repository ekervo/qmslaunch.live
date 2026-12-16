/**
 * Creator-supplied token details (description, links, small logo). The JSON is emitted once in the
 * TokenMetadata event when the token is created, so it lives onchain and needs no server.
 * Everything read back from the chain is untrusted text and is validated before display.
 */

export const MAX_DESCRIPTION = 256
export const MAX_NAME = 32
export const MAX_TICKER = 10
export const LOGO_SIZE = 128
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024

export interface TokenMetadata {
  description?: string
  image?: string
  x?: string
  telegram?: string
  website?: string
}

const IMAGE_DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/

export function isSafeImage(value: unknown): value is string {
  return typeof value === 'string' && value.length < 40_000 && IMAGE_DATA_URL.test(value)
}

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().slice(0, max)
  return trimmed === '' ? undefined : trimmed
}

/** Turn a user-typed handle or URL into a safe https URL, or undefined when it is not usable. */
export function normalizeLink(kind: 'x' | 'telegram' | 'website', raw: string | undefined): string | undefined {
  const value = raw?.trim()
  if (!value) return undefined
  try {
    if (kind === 'x') {
      const handle = value.replace(/^(https?:\/\/)?(www\.)?(x|twitter)\.com\//i, '').replace(/^@/, '').split(/[/?#]/)[0]
      return /^[A-Za-z0-9_]{1,15}$/.test(handle) ? `https://x.com/${handle}` : undefined
    }
    if (kind === 'telegram') {
      const path = value.replace(/^(https?:\/\/)?(www\.)?(t\.me|telegram\.me)\//i, '').replace(/^@/, '').split(/[?#]/)[0]
      return /^[A-Za-z0-9_+/-]{3,64}$/.test(path) ? `https://t.me/${path}` : undefined
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:\/\//i.test(value)) return undefined
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}

/** Serialise only the fields the creator filled in. */
export function encodeMetadata(input: TokenMetadata): string {
  const clean: TokenMetadata = {
    description: text(input.description, MAX_DESCRIPTION),
    image: isSafeImage(input.image) ? input.image : undefined,
    x: normalizeLink('x', input.x),
    telegram: normalizeLink('telegram', input.telegram),
    website: normalizeLink('website', input.website),
  }
  const entries = Object.entries(clean).filter(([, value]) => value !== undefined)
  return entries.length === 0 ? '' : JSON.stringify({ v: 1, ...Object.fromEntries(entries) })
}

/** Parse and re-validate metadata read from chain logs. Never trust the stored JSON as-is. */
export function parseMetadata(raw: string | undefined): TokenMetadata {
  if (!raw) return {}
  try {
    const data: unknown = JSON.parse(raw)
    if (typeof data !== 'object' || data === null) return {}
    const record = data as Record<string, unknown>
    return {
      description: text(record.description, MAX_DESCRIPTION),
      image: isSafeImage(record.image) ? record.image : undefined,
      x: normalizeLink('x', typeof record.x === 'string' ? record.x : undefined),
      telegram: normalizeLink('telegram', typeof record.telegram === 'string' ? record.telegram : undefined),
      website: normalizeLink('website', typeof record.website === 'string' ? record.website : undefined),
    }
  } catch {
    return {}
  }
}

/** Resize an uploaded image to a small square data URL so it fits comfortably in transaction logs. */
export async function fileToLogo(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error('Use a PNG, JPG, WEBP or GIF image.')
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('Image must be 2 MB or smaller.')
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = LOGO_SIZE
  canvas.height = LOGO_SIZE
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not process this image.')
  const side = Math.min(bitmap.width, bitmap.height)
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, LOGO_SIZE, LOGO_SIZE)
  bitmap.close()
  const webp = canvas.toDataURL('image/webp', 0.82)
  const result = isSafeImage(webp) ? webp : canvas.toDataURL('image/jpeg', 0.82)
  if (!isSafeImage(result)) throw new Error('Could not process this image.')
  return result
}
