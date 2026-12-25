import { NextResponse } from 'next/server'
import { fail, hostRoute, loadRound, moveRound, publish } from '../../../../_host'
import { clampInt, LIMITS } from '@/lib/herdvote/rules'

export const dynamic = 'force-dynamic'

export const POST = hostRoute(async ({ s, code }, body) => {
  const round = await loadRound(s, code, body.roundId)
  if (!round || round.status !== 'shown') return fail('WRONG_STATE', 409)
  const seconds = clampInt(round.question_seconds, LIMITS.minSeconds, LIMITS.maxSeconds, 30)
  const deadline = new Date(Date.now() + seconds * 1000).toISOString()
  if (!(await moveRound(s, round, { status: 'running', timer_deadline: deadline }))) return fail('WRONG_STATE', 409)
  await publish(code, { type: 'timer:start' })
  return NextResponse.json({ ok: true })
})
