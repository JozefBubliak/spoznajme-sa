// Počet kôl. { reset: true } vráti moderátora na výber kategórií.
import { NextResponse } from 'next/server'
import { fail, hostRoute } from '../../_host'
import { levelOf } from '../../_access'
import { sizeLimits } from '@/lib/herdvote/rules'

export const dynamic = 'force-dynamic'

export const POST = hostRoute(async ({ s, code, user, game }, body) => {
  if (game.phase !== 'config' && game.phase !== 'round_setup') return fail('WRONG_STATE', 409)

  const reset = body.reset === true
  const total = Number(body.totalRounds)
  const level = await levelOf(user, game.settings)
  if (level === 'none') return fail('NO_ACCESS', 402)
  if (!reset && (!Number.isInteger(total) || total < 1)) return fail('BAD_INPUT')
  if (!reset && total > sizeLimits(level).rounds) return level === 'trial' ? fail('TRIAL_LIMIT', 402) : fail('BAD_INPUT')

  // Najprv fáza, a len ak sa hra medzitým nespustila. Rozohratá hra sa tak nedá vrátiť na začiatok.
  const { data: moved, error } = await s
    .from('herd_games')
    .update(reset ? { phase: 'config', total_rounds: 0 } : { phase: 'round_setup', total_rounds: total })
    .eq('code', code)
    .eq('phase', game.phase)
    .select('code')
  if (error) throw error
  if (!moved?.length) return fail('WRONG_STATE', 409)
  const cleared = await s.from('herd_rounds').delete().eq('game_code', code).eq('status', 'ready')
  if (cleared.error) throw cleared.error
  return NextResponse.json({ ok: true })
})
