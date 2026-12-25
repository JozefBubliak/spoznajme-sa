// Ukončí hru. Hráčov nemaže, aby na telefónoch zostalo pódium a dala sa spustiť odveta.
import { NextResponse } from 'next/server'
import { hostRoute, publish } from '../../_host'

export const dynamic = 'force-dynamic'

export const POST = hostRoute(async ({ s, code }) => {
  const rounds = await s.from('herd_rounds').update({ status: 'finished' }).eq('game_code', code)
  if (rounds.error) throw rounds.error
  const { error } = await s.from('herd_games').update({ phase: 'final' }).eq('code', code)
  if (error) throw error
  await publish(code, { type: 'game:changed' })
  return NextResponse.json({ ok: true })
})
