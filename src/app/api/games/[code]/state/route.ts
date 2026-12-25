// Stav hry pre jednu obrazovku. Správna odpoveď odíde zo servera až po uzamknutí otázky.
import { NextResponse } from 'next/server'
import { getSession } from '../../_session'
import { fail, type GameSettings, type RoundRow, type RouteContext } from '../../_host'
import { levelOf } from '../../_access'
import { isPlayerToken, playerPin } from '../../_token'
import { supabaseServer } from '@/integrations/supabase/server'
import { EMPTY_STATS, normalizeCode, rankPlayers } from '@/lib/herdvote/rules'

export const dynamic = 'force-dynamic'

const REVEALED = ['locked', 'results', 'finished']

export async function GET(req: Request, context: RouteContext) {
  const code = normalizeCode((await context.params).code)
  const playerId = new URL(req.url).searchParams.get('playerId')
  // Id hráča je verejné, preto bez tokenu neukážeme jeho odpoveď.
  const me = playerId && isPlayerToken(code, playerId, req.headers.get('x-herd-token')) ? playerId : null

  try {
    const s = supabaseServer()
    const [session, gameRes, playersRes] = await Promise.all([
      getSession().catch(() => null),
      s.from('herd_games')
        .select('code, phase, total_rounds, active_round_index, lobby_locked, owner_id, settings')
        .eq('code', code)
        .maybeSingle(),
      s.from('herd_players').select('id, name, score').eq('game_code', code).order('joined_at', { ascending: true }),
    ])
    if (gameRes.error || playersRes.error) throw gameRes.error ?? playersRes.error
    const game = gameRes.data
    if (!game) return fail('GAME_NOT_FOUND', 404)

    const isOwner = !!session?.user && game.owner_id === session.user.id
    const roster = (playersRes.data ?? []) as { id: string; name: string; score: number }[]
    const players = rankPlayers(roster)
    const stats = (game.settings as GameSettings | null)?.stats ?? {}
    const myPlayer = me ? players.find((p) => p.id === me) ?? null : null

    const result: Record<string, unknown> = {
      code: game.code,
      phase: game.phase ?? 'lobby',
      lobby_locked: !!game.lobby_locked,
      total_rounds: game.total_rounds ?? 0,
      isOwner,
      playerCount: players.length,
      players: isOwner ? players.map((p) => ({ ...p, pin: playerPin(code, p.id) })) : players,
      forPlayer: playerId,
      myPlayer,
      myStats: myPlayer ? stats[myPlayer.id] ?? EMPTY_STATS : null,
      serverNow: Date.now(),
    }

    // Moderátorovi povedz, či môže nastaviť plnú hru a dať odvetu.
    if (isOwner && game.phase !== 'playing') result.level = await levelOf(session!.user, game.settings as GameSettings | null)

    if (game.phase === 'playing' || game.phase === 'round_setup') {
      const { data, error } = await s
        .from('herd_rounds')
        .select('id, idx, status, q_index, count, timer_deadline, question_seconds, settings')
        .eq('game_code', code)
        .order('idx', { ascending: true })
      if (error) throw error

      const rounds = (data ?? []) as RoundRow[]
      const publicRound = (r: RoundRow) => ({
        id: r.id,
        idx: r.idx,
        status: r.status,
        q_index: r.q_index ?? 0,
        count: r.count,
        timer_deadline: r.timer_deadline,
        question_seconds: r.question_seconds ?? 30,
      })
      result.rounds = rounds.map(publicRound)

      const active =
        game.phase === 'playing'
          ? rounds.find((r) => !['ready', 'finished'].includes(r.status)) ?? rounds.find((r) => r.idx === game.active_round_index)
          : undefined

      if (active) {
        result.round = publicRound(active)
        const qIndex = active.q_index ?? 0
        const ids = active.settings?.questions ?? []
        const open = active.status === 'running'
        const revealed = REVEALED.includes(active.status)

        const [question, answers, mine] = await Promise.all([
          ids[qIndex]
            ? s.from('herd_questions')
                .select('id, question_text, answer_a, answer_b, answer_c, answer_d, correct_answer, fun_fact')
                .eq('id', ids[qIndex])
                .maybeSingle()
            : Promise.resolve({ data: null, error: null }),
          open || revealed
            ? s.from('herd_answers').select('answer').eq('game_code', code).eq('round_id', active.id).eq('q_index', qIndex)
            : Promise.resolve({ data: [], error: null }),
          myPlayer && (open || revealed)
            ? s.from('herd_answers')
                .select('answer')
                .eq('game_code', code)
                .eq('round_id', active.id)
                .eq('q_index', qIndex)
                .eq('player_id', myPlayer.id)
                .limit(1)
            : Promise.resolve({ data: [], error: null }),
        ])
        const err = question.error ?? answers.error ?? mine.error
        if (err) throw err

        const q = question.data
        if (q) {
          result.question = {
            id: q.id,
            text: q.question_text,
            a: q.answer_a,
            b: q.answer_b,
            c: q.answer_c,
            d: q.answer_d,
            correct: revealed ? String(q.correct_answer).trim().toUpperCase() : null,
            // Zaujímavosť číta nahlas moderátor.
            funFact: revealed && isOwner ? q.fun_fact ?? null : null,
            qIndex,
            total: ids.length,
          }
        }
        result.myAnswer = mine.data?.[0]?.answer ?? null

        const given = answers.data ?? []
        result.answeredCount = given.length
        if (revealed) {
          const spread: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 }
          for (const a of given) if (a.answer && a.answer in spread) spread[a.answer]++
          result.answerStats = spread
        }
      }
    }

    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[herd-vote] state', err)
    return fail('SERVER', 500)
  }
}
