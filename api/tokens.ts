import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getAddress, isAddress } from 'viem'
import { CHAIN_ID, EXPLORER_URL, LAUNCHPADS, getClient } from './_lib/config.js'
import { HttpError, handlePreflight, requireMethod, sendError, sendJson, setCache, setPublicCors } from './_lib/http.js'
import { readTokens } from './_lib/tokens.js'
import { launchpadAbi } from '../src/lib/launchpadAbi.js'
import { formatEther } from 'viem'

/**
 * GET /api/tokens                list launches, newest first (?limit=1..100, ?offset=0.., ?graduated=true|false)
 * GET /api/tokens?address=0x...  one launch
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  setPublicCors(res, 'GET')
  if (handlePreflight(req, res)) return
  try {
    requireMethod(req, ['GET'])
    const client = getClient()
    const [creationFee, graduationTarget, tokens] = await Promise.all([
      client.readContract({ address: LAUNCHPADS[0].address, abi: launchpadAbi, functionName: 'creationFee' }),
      client.readContract({ address: LAUNCHPADS[0].address, abi: launchpadAbi, functionName: 'graduationTarget' }),
      readTokens(),
    ])

    const lookup = typeof req.query.address === 'string' ? req.query.address : undefined
    if (lookup !== undefined) {
      if (!isAddress(lookup)) throw new HttpError(400, 'invalid_address', 'address must be a 0x wallet or token address.')
      const wanted = getAddress(lookup)
      const token = tokens.find((entry) => entry.address === wanted)
      if (!token) throw new HttpError(404, 'token_not_found', 'No launch with this address (only the newest 200 are indexed).')
      setCache(res, 5)
      sendJson(res, 200, { chainId: CHAIN_ID, token: { ...token, explorerUrl: `${EXPLORER_URL}/token/${token.address}` } })
      return
    }

    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? '50'), 10) || 50))
    const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0)
    const filter = req.query.graduated === 'true' ? true : req.query.graduated === 'false' ? false : undefined
    const filtered = filter === undefined ? tokens : tokens.filter((token) => token.graduated === filter)

    setCache(res, 5)
    sendJson(res, 200, {
      chainId: CHAIN_ID,
      /** The launchpad new tokens are created on (V2 when configured, else V1). */
      launchpad: LAUNCHPADS[0].address,
      launchpads: LAUNCHPADS,
      creationFeeQms: formatEther(creationFee),
      graduationTargetQms: formatEther(graduationTarget),
      total: filtered.length,
      limit,
      offset,
      tokens: filtered.slice(offset, offset + limit),
    })
  } catch (error) {
    sendError(res, error)
  }
}
