import { NextResponse } from 'next/server'
import { fail, publish, readBody, type RouteContext } from '../../_host'
import { isPlayerToken } from '../../_token'
import { supabaseServer } from '@/integrations/supabase/server'
import { answerDecision, isLetter, isUuid, normalizeCode } from '@/lib/herdvote/rules'

export const dynamic = 'force-dynamic'

export async function POST(req: Request, context: RouteContext) {
  const receivedAt = Date.now()
  const code = normalizeCode((await context.params).code)
  const { playerId, token, roundId, qIndex, answer } = await readBody(req)
  if (!isUuid(playerId) || !isUuid(roundId) || !Number.isInteger(qIndex) || !isLetter(answer)) return fail('BAD_INPUT')
  if (!isPlayerToken(code, playerId, token)) return fail('BAD_PLAYER', 403)

  try {
    const s = supabaseServer()
    const mine = { game_code: code, player_id: playerId, round_id: roundId, q_index: qIndex as number }
    const [round, existing] = await Promise.all([
      s.from('herd_rounds').select('status, q_index, timer_deadline').eq('id', roundId).eq('game_code', code).maybeSingle(),
      s.from('herd_answers').select('answer').match(mine).limit(1),
    ])
    if (round.error || existing.error) throw round.error ?? existing.error
    // Platí prvá odpoveď. Vrátime ju, aby mal hráč na obrazovke to, čo sa naozaj počíta.
    if (existing.data?.length) return NextResponse.json({ ok: true, answer: existing.data[0].answer })

    const decision = answerDecision(round.data, qIndex as number, receivedAt)
    if (decision !== 'ok') return fail(decision, 409)

    const { error } = await s.from('herd_answers').insert({ ...mine, answer, answered_at: new Date(receivedAt).toISOString() })
    if (error && error.code !== '23505') throw error

    const { count } = await s
      .from('herd_answers')
      .select('id', { count: 'exact', head: true })
      .match({ game_code: code, round_id: roundId, q_index: qIndex })
    await publish(code, { type: 'answer:count', roundId, qIndex: qIndex as number, count: count ?? 0 })
    return NextResponse.json({ ok: true, answer })
  } catch (err) {
    console.error('[herd-vote] answer', err)
    return fail('SERVER', 500)
  }
}
