// Zavrie vstup do hry, alebo ho ({ locked: false }) znova otvorí pre oneskorencov.
import { NextResponse } from 'next/server'
import { fail, hostRoute, publish } from '../../_host'

export const dynamic = 'force-dynamic'

export const POST = hostRoute(async ({ s, code, game }, body) => {
  if (game.phase === 'final') return fail('GAME_OVER', 409)
  const locked = body.locked !== false
  const leavingLobby = game.phase === 'lobby' && locked

  if (leavingLobby) {
    const { count, error } = await s
      .from('herd_players')
      .select('id', { count: 'exact', head: true })
      .eq('game_code', code)
    if (error) throw error
    if (!count) return fail('NO_PLAYERS', 409)
  }

  const { error } = await s
    .from('herd_games')
    .update({ lobby_locked: locked, ...(leavingLobby ? { phase: 'config' } : {}) })
    .eq('code', code)
  if (error) throw error
  await publish(code, { type: 'game:changed' })
  return NextResponse.json({ ok: true })
})
