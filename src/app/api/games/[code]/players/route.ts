// Vstup hráča do hry (bez registrácie) a návrat pod tým istým menom cez kód.
import { NextResponse } from 'next/server'
import { fail, publish, readBody, type RouteContext } from '../../_host'
import { isPlayerPin, playerPin, playerToken } from '../../_token'
import { supabaseServer } from '@/integrations/supabase/server'
import { joinDecision, nameKey, normalizeCode, normalizeName } from '@/lib/herdvote/rules'

export const dynamic = 'force-dynamic'

export async function POST(req: Request, context: RouteContext) {
  const code = normalizeCode((await context.params).code)
  const body = await readBody(req)
  const name = normalizeName(body.name)
  if (!name) return fail('NAME_REQUIRED')

  try {
    const s = supabaseServer()
    const [game, roster] = await Promise.all([
      s.from('herd_games').select('phase, lobby_locked').eq('code', code).maybeSingle(),
      s.from('herd_players').select('id, name').eq('game_code', code),
    ])
    if (game.error || roster.error) throw game.error ?? roster.error
    if (!game.data) return fail('GAME_NOT_FOUND', 404)

    const enter = (p: { id: string; name: string }) =>
      NextResponse.json({ playerId: p.id, name: p.name, token: playerToken(code, p.id), pin: playerPin(code, p.id) })

    const players = roster.data ?? []
    const existing = players.find((p) => nameKey(p.name) === nameKey(name))
    if (existing) {
      // Meno pozná každý, preto na návrat nestačí. Treba aj kód od moderátora.
      if (!body.pin) return fail('NAME_TAKEN', 409)
      return isPlayerPin(code, existing.id, body.pin) ? enter(existing) : fail('WRONG_PIN', 403)
    }
    if (body.pin) return fail('WRONG_PIN', 403)

    const decision = joinDecision(game.data, players.length)
    if (decision !== 'ok') return fail(decision, 409)

    const { data: player, error } = await s
      .from('herd_players')
      .insert({ game_code: code, name, score: 0 })
      .select('id, name')
      .single()
    if (error?.code === '23505') return fail('NAME_TAKEN', 409)
    if (error) throw error

    await publish(code, { type: 'player:joined' })
    return enter(player as { id: string; name: string })
  } catch (err) {
    console.error('[herd-vote] join', err)
    return fail('SERVER', 500)
  }
}
