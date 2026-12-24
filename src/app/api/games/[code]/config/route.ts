// Počet kôl. { reset: true } vráti moderátora na výber kategórií.
import { NextResponse } from 'next/server'
import { fail, hostRoute } from '../../_host'
import { LIMITS } from '@/lib/herdvote/rules'

export const dynamic = 'force-dynamic'

export const POST = hostRoute(async ({ s, code, game }, body) => {
  if (game.phase !== 'config' && game.phase !== 'round_setup') return fail('WRONG_STATE', 409)

  const reset = body.reset === true
  const total = Number(body.totalRounds)
  if (!reset && (!Number.isInteger(total) || total < 1 || total > LIMITS.rounds)) return fail('BAD_INPUT')

  const cleared = await s.from('herd_rounds').delete().eq('game_code', code)
  if (cleared.error) throw cleared.error
  const { error } = await s
    .from('herd_games')
    .update(reset ? { phase: 'config', total_rounds: 0 } : { phase: 'round_setup', total_rounds: total })
    .eq('code', code)
  if (error) throw error
  return NextResponse.json({ ok: true })
})
