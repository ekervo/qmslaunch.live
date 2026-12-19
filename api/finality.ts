import type { VercelRequest, VercelResponse } from '@vercel/node'
import { CHAIN_ID, getClient } from './_lib/config.js'
import { handlePreflight, requireMethod, sendError, sendJson, setCache, setPublicCors } from './_lib/http.js'

/** GET /api/finality: the chain head next to the latest block QMS finality has signed. */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  setPublicCors(res, 'GET')
  if (handlePreflight(req, res)) return
  try {
    requireMethod(req, ['GET'])
    const client = getClient()
    const [latest, safe, finalized] = await Promise.all([
      client.getBlock({ blockTag: 'latest' }),
      client.getBlock({ blockTag: 'safe' }).catch(() => undefined),
      client.getBlock({ blockTag: 'finalized' }),
    ])
    const summary = (block: typeof latest) => ({ number: block.number.toString(), hash: block.hash, timestamp: Number(block.timestamp) })
    const lagBlocks = Number(latest.number - finalized.number)
    const lagSeconds = Math.max(0, Number(latest.timestamp - finalized.timestamp))

    setCache(res, 5)
    sendJson(res, 200, {
      chainId: CHAIN_ID,
      latest: summary(latest),
      safe: safe ? summary(safe) : null,
      finalized: summary(finalized),
      lagBlocks,
      lagSeconds,
      status: lagBlocks <= 0 ? 'final' : 'finalizing',
      scheme: {
        name: 'QMS v1 hybrid finality',
        signatures: ['ML-DSA-44', 'Ed25519'],
        note: 'A block is final only when both the post-quantum (ML-DSA-44, FIPS 204) and the Ed25519 signature verify.',
      },
      fetchedAt: Math.floor(Date.now() / 1000),
    })
  } catch (error) {
    sendError(res, error)
  }
}
