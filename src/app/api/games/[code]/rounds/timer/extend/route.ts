// Pridá čas k bežiacej otázke.
import { NextResponse } from 'next/server'
import { fail, hostRoute, loadRound, moveRound, publish } from '../../../../_host'
import { clampInt } from '@/lib/herdvote/rules'

export const dynamic = 'force-dynamic'

export const POST = hostRoute(async ({ s, code }, body) => {
  const round = await loadRound(s, code, body.roundId)
  if (!round || round.status !== 'running') return fail('WRONG_STATE', 409)
  const base = Math.max(Date.now(), round.timer_deadline ? Date.parse(round.timer_deadline) : 0)
  const deadline = new Date(base + clampInt(body.seconds, 1, 120, 10) * 1000).toISOString()
  if (!(await moveRound(s, round, { timer_deadline: deadline }))) return fail('WRONG_STATE', 409)
  await publish(code, { type: 'timer:start' })
  return NextResponse.json({ ok: true })
})
