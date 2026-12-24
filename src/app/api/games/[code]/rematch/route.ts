// Odveta: tí istí hráči a kód, nulové skóre, otvorený vstup. Použité otázky si hra pamätá ďalej.
import { NextResponse } from 'next/server'
import { fail, hostRoute, publish } from '../../_host'
import { levelOf } from '../../_access'

export const dynamic = 'force-dynamic'

export const POST = hostRoute(async ({ s, code, user, game }) => {
  if (game.phase !== 'final') return fail('WRONG_STATE', 409)
  // Odveta je ďalšia hra, patrí teda len k plnej verzii.
  if ((await levelOf(user, game.settings)) !== 'full') return fail('NO_ACCESS', 402)
  for (const step of [
    () => s.from('herd_answers').delete().eq('game_code', code),
    () => s.from('herd_rounds').delete().eq('game_code', code),
    () => s.from('herd_players').update({ score: 0 }).eq('game_code', code),
    () => s.from('herd_games').update({
      phase: 'lobby', lobby_locked: false, total_rounds: 0, active_round_index: 0,
      settings: { ...(game.settings ?? {}), stats: {} },
    }).eq('code', code),
  ]) {
    const { error } = await step()
    if (error) throw error
  }
  await publish(code, { type: 'game:changed' })
  return NextResponse.json({ ok: true })
})
