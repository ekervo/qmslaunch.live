import type { VercelRequest, VercelResponse } from '@vercel/node'
import { generateIdea } from '../_lib/ai.js'
import { CHAIN_ID, LAUNCHPAD_ADDRESS, getClient } from '../_lib/config.js'
import { HttpError, clientIp, rateLimit, readBody, requireMethod, sendError, sendJson } from '../_lib/http.js'
import { readTokens } from '../_lib/tokens.js'
import { launchpadAbi } from '../../src/lib/launchpadAbi.js'

/**
 * POST /api/ai/generate-token   { prompt }  ->  { name, symbol, description, tags, isDuplicate }
 *
 * Only the site itself calls this, so there are deliberately no CORS headers. It holds the DeepSeek key,
 * which is why it is rate limited per IP.
 */

const MAX_PROMPT = 300
const LIMIT = 10
const WINDOW_MS = 60_000

/** True when a launch on the QMS launchpad already uses this ticker (compared without case). */
async function symbolExists(symbol: string): Promise<{ checked: boolean; duplicate: boolean; existing?: string }> {
  try {
    const tokens = await readTokens()
    const match = tokens.find((token) => token.symbol.toUpperCase() === symbol.toUpperCase())
    if (match) return { checked: true, duplicate: true, existing: match.address }
    // readTokens only indexes the newest launches, so confirm the total fits before saying "unique".
    const total = await getClient().readContract({ address: LAUNCHPAD_ADDRESS, abi: launchpadAbi, functionName: 'allTokensLength' })
    return { checked: total <= BigInt(tokens.length), duplicate: false }
  } catch {
    return { checked: false, duplicate: false }
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    requireMethod(req, ['POST'])
    const limit = rateLimit(`ai:${clientIp(req)}`, LIMIT, WINDOW_MS)
    res.setHeader('X-RateLimit-Limit', String(LIMIT))
    res.setHeader('X-RateLimit-Remaining', String(limit.remaining))
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds))
      throw new HttpError(429, 'rate_limited', `Too many requests. Try again in ${limit.retryAfterSeconds}s.`)
    }

    const body = readBody(req)
    const prompt = typeof body.prompt === 'string' ? body.prompt.replace(/\s+/g, ' ').trim() : ''
    if (prompt.length < 3) throw new HttpError(400, 'invalid_prompt', 'Describe your token idea in a few words.')
    if (prompt.length > MAX_PROMPT) throw new HttpError(400, 'invalid_prompt', `Keep the idea under ${MAX_PROMPT} characters.`)

    const { idea, source } = await generateIdea(prompt)
    const duplicate = await symbolExists(idea.symbol)

    res.setHeader('Cache-Control', 'no-store')
    sendJson(res, 200, {
      chainId: CHAIN_ID,
      name: idea.name,
      symbol: idea.symbol,
      description: idea.description,
      tags: idea.tags,
      isDuplicate: duplicate.duplicate,
      duplicateCheck: duplicate.checked ? 'complete' : 'partial',
      existingToken: duplicate.existing ?? null,
      source,
    })
  } catch (error) {
    sendError(res, error)
  }
}
