// Preskočí otázku bez bodovania.
import { advance, fail, hostRoute, loadRound } from '../../../_host'

export const dynamic = 'force-dynamic'

export const POST = hostRoute(async ({ s, code }, body) => {
  const round = await loadRound(s, code, body.roundId)
  if (!round || !['shown', 'running', 'locked'].includes(round.status)) return fail('WRONG_STATE', 409)
  return advance(s, code, round)
})
