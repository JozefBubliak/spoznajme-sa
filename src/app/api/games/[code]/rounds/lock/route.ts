import { NextResponse } from 'next/server'
import { fail, hostRoute, loadRound, moveRound, publish } from '../../../_host'

export const dynamic = 'force-dynamic'

export const POST = hostRoute(async ({ s, code }, body) => {
  const round = await loadRound(s, code, body.roundId)
  if (!round || (Number.isInteger(body.qIndex) && body.qIndex !== (round.q_index ?? 0))) return fail('WRONG_STATE', 409)
  if (round.status === 'locked') return NextResponse.json({ ok: true })
  if (round.status !== 'running') return fail('WRONG_STATE', 409)
  if (await moveRound(s, round, { status: 'locked' })) await publish(code, { type: 'round:lock' })
  return NextResponse.json({ ok: true })
})
