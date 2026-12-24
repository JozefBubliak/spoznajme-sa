import 'server-only'
import { NextResponse } from 'next/server'
import { getSession } from './_session'
import { supabaseServer } from '@/integrations/supabase/server'
import { RealtimeServer } from '@/lib/realtime/server'
import { channelFor, type HerdEvent } from '@/lib/realtime/types'
import type { HostUser } from './_access'
import { isUuid, normalizeCode, type PlayerStats } from '@/lib/herdvote/rules'

export type RouteContext = { params: Promise<{ code: string }> }
export type Db = ReturnType<typeof supabaseServer>

export type GameSettings = { stats?: Record<string, PlayerStats>; trial?: boolean }

export type HostGame = {
  code: string
  owner_id: string
  phase: string
  lobby_locked: boolean | null
  total_rounds: number | null
  settings: GameSettings | null
}

export type RoundRow = {
  id: string
  idx: number
  status: string
  q_index: number | null
  count: number
  category: string
  question_seconds: number | null
  timer_deadline: string | null
  settings: { questions?: string[]; scoring?: unknown; scoredQ?: number } | null
}

export function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status })
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const body = await req.json().catch(() => null)
  return body && typeof body === 'object' && !Array.isArray(body) ? body : {}
}

type Host = { s: Db; code: string; userId: string; user: HostUser; game: HostGame }

/** Každá moderátorská akcia ide cez túto kontrolu: prihlásený a zároveň vlastník hry. */
export function hostRoute(handler: (host: Host, body: Record<string, unknown>) => Promise<Response>) {
  return async (req: Request, context: RouteContext): Promise<Response> => {
    const code = normalizeCode((await context.params).code)
    try {
      const session = await getSession()
      if (!session) return fail('UNAUTHORIZED', 401)
      // Telo treba načítať pred stavom hry. Inak by zámerne pomalá požiadavka konala podľa dávno neplatného stavu.
      const body = await readBody(req)
      const s = supabaseServer()
      const { data: game, error } = await s
        .from('herd_games')
        .select('code, owner_id, phase, lobby_locked, total_rounds, settings')
        .eq('code', code)
        .eq('owner_id', session.user.id)
        .maybeSingle()
      if (error) throw error
      if (!game) return fail('GAME_NOT_FOUND', 404)
      return await handler({ s, code, userId: session.user.id, user: session.user, game: game as HostGame }, body)
    } catch (err) {
      console.error(`[herd-vote] ${new URL(req.url).pathname}`, err)
      return fail('SERVER', 500)
    }
  }
}

export async function loadRound(s: Db, code: string, roundId: unknown): Promise<RoundRow | null> {
  if (!isUuid(roundId)) return null
  const { data, error } = await s
    .from('herd_rounds')
    .select('id, idx, status, q_index, count, category, question_seconds, timer_deadline, settings')
    .eq('id', roundId)
    .eq('game_code', code)
    .maybeSingle()
  if (error) throw error
  return data as RoundRow | null
}

/**
 * Zmení kolo iba vtedy, ak je stále v stave, z ktorého moderátor vychádzal.
 * Dvojklik alebo dve otvorené obrazovky tak nikdy nepreskočia otázku.
 */
export async function moveRound(s: Db, round: RoundRow, changes: Record<string, unknown>): Promise<boolean> {
  const { data, error } = await s
    .from('herd_rounds')
    .update(changes)
    .eq('id', round.id)
    .eq('status', round.status)
    .eq('q_index', round.q_index ?? 0)
    .select('id')
  if (error) throw error
  return (data?.length ?? 0) > 0
}

export function publish(code: string, event: HerdEvent) {
  return RealtimeServer.publish(channelFor(code), event)
}

/** Posunie hru na ďalšiu otázku, alebo uzavrie kolo a po poslednom kole aj hru. */
export async function advance(s: Db, code: string, round: RoundRow): Promise<Response> {
  const next = (round.q_index ?? 0) + 1
  const finished = next >= (round.settings?.questions?.length ?? 0)
  const moved = await moveRound(
    s,
    round,
    finished
      ? { status: 'finished', timer_deadline: null }
      : { status: 'shown', q_index: next, timer_deadline: null },
  )
  if (!moved) return fail('WRONG_STATE', 409)

  if (finished) {
    const { count, error } = await s
      .from('herd_rounds')
      .select('id', { count: 'exact', head: true })
      .eq('game_code', code)
      .neq('status', 'finished')
    if (error) throw error
    if (!count) {
      const { error: finalErr } = await s.from('herd_games').update({ phase: 'final' }).eq('code', code)
      if (finalErr) throw finalErr
    }
  }
  await publish(code, { type: finished ? 'round:finish' : 'question:show' })
  return NextResponse.json({ ok: true, finished })
}
