import type { VercelRequest, VercelResponse } from '@vercel/node'

export class HttpError extends Error {
  status: number
  code: string
  extra: Record<string, unknown>
  constructor(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.extra = extra
  }
}

/** Public, read-only or unsigned-transaction endpoints: any origin may call them. */
export function setPublicCors(res: VercelResponse, methods: string): void {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', `${methods}, OPTIONS`)
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Access-Control-Max-Age', '86400')
}

/** Answers the CORS preflight. Returns true when the request is finished. */
export function handlePreflight(req: VercelRequest, res: VercelResponse): boolean {
  if (req.method !== 'OPTIONS') return false
  res.status(204).end()
  return true
}

/** JSON replacer: bigint values are sent as decimal strings. */
export function toJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => (typeof item === 'bigint' ? item.toString() : item))
}

export function sendJson(res: VercelResponse, status: number, body: unknown): void {
  res.status(status)
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.send(toJson(body))
}

/** Edge/CDN caching for read endpoints. */
export function setCache(res: VercelResponse, seconds: number): void {
  res.setHeader('Cache-Control', `public, s-maxage=${seconds}, stale-while-revalidate=${seconds * 2}`)
}

export function sendError(res: VercelResponse, error: unknown): void {
  if (error instanceof HttpError) {
    sendJson(res, error.status, { error: error.code, message: error.message, ...error.extra })
    return
  }
  console.error('api error', error instanceof Error ? error.message : error)
  sendJson(res, 500, { error: 'internal_error', message: 'Something went wrong. Please try again.' })
}

export function requireMethod(req: VercelRequest, allowed: string[]): void {
  if (!req.method || !allowed.includes(req.method)) {
    throw new HttpError(405, 'method_not_allowed', `Use ${allowed.join(' or ')}.`)
  }
}

/** The JSON body as an object. Throws a 400 when it is missing or not a JSON object. */
export function readBody(req: VercelRequest): Record<string, unknown> {
  let body: unknown = req.body
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body)
    } catch {
      throw new HttpError(400, 'invalid_json', 'The request body must be valid JSON.')
    }
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'invalid_body', 'Send a JSON object with Content-Type: application/json.')
  }
  return body as Record<string, unknown>
}

export function clientIp(req: VercelRequest): string {
  const forwarded = req.headers['x-forwarded-for']
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim()
  return first || req.socket?.remoteAddress || 'unknown'
}

interface Bucket {
  count: number
  resetAt: number
}
const buckets = new Map<string, Bucket>()

export interface RateResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
}

/**
 * Fixed-window, per-key limiter kept in function memory. On a serverless host every warm instance has its
 * own counters, so this is best-effort protection against casual abuse, not a hard global quota.
 */
export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): RateResult {
  if (buckets.size > 5_000) {
    for (const [name, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(name)
  }
  const bucket = buckets.get(key)
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 }
  }
  bucket.count += 1
  const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
  return { allowed: bucket.count <= limit, remaining: Math.max(0, limit - bucket.count), retryAfterSeconds }
}
