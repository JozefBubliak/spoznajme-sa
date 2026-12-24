// Vyhodnotí uzamknutú otázku a pripíše body, vždy práve raz.
import { NextResponse } from 'next/server'
import { fail, hostRoute, loadRound, moveRound, publish } from '../../../_host'
import { calculateRoundScores } from '@/lib/herdvote/scoring'
import { nextStats, sanitizeScoring, type Letter } from '@/lib/herdvote/rules'

export const dynamic = 'force-dynamic'

export const POST = hostRoute(async ({ s, code, game }, body) => {
  const round = await loadRound(s, code, body.roundId)
  if (!round) return fail('WRONG_STATE', 409)
  if (round.status === 'results') return NextResponse.json({ ok: true })
  if (round.status !== 'locked') return fail('WRONG_STATE', 409)

  const qIndex = round.q_index ?? 0
  const questionId = round.settings?.questions?.[qIndex]
  if (!questionId) return fail('WRONG_STATE', 409)

  const [question, answers, roster] = await Promise.all([
    s.from('herd_questions').select('correct_answer').eq('id', questionId).single(),
    s.from('herd_answers').select('player_id, answer, answered_at').eq('round_id', round.id).eq('q_index', qIndex),
    s.from('herd_players').select('id, name, score').eq('game_code', code),
  ])
  const loadErr = question.error ?? answers.error ?? roster.error
  if (loadErr) throw loadErr

  const correct = String(question.data!.correct_answer).trim().toUpperCase() as Letter
  const players = (roster.data ?? []) as { id: string; name: string; score: number }[]
  const given = new Map((answers.data ?? []).map((a) => [a.player_id as string, a]))
  const stats = game.settings?.stats ?? {}

  const points = calculateRoundScores(
    players.filter((p) => given.has(p.id)).map((p) => ({
      playerId: p.id,
      roundId: round.id,
      qIndex,
      answer: given.get(p.id)!.answer as Letter,
      ts: Date.parse(given.get(p.id)!.answered_at as string),
    })),
    correct,
    round.id,
    qIndex,
    sanitizeScoring(round.settings?.scoring),
    {
      allPlayerIds: players.map((p) => p.id),
      streakByPlayer: Object.fromEntries(players.map((p) => [p.id, stats[p.id]?.streak ?? 0])),
      durationMs: round.question_seconds ? round.question_seconds * 1000 : null,
      deadlineMs: round.timer_deadline ? Date.parse(round.timer_deadline) : null,
    },
  )

  // Bodovanie si „zoberie“ len prvá požiadavka. Dvojklik tak nepripíše body dvakrát.
  const { data: claimed, error: claimErr } = await s
    .from('herd_rounds')
    .update({ settings: { ...round.settings, scoredQ: qIndex } })
    .eq('id', round.id)
    .eq('status', 'locked')
    .eq('q_index', qIndex)
    .or(`settings->>scoredQ.is.null,settings->>scoredQ.neq.${qIndex}`)
    .select('id')
  if (claimErr) throw claimErr

  if (claimed?.length && players.length) {
    const scores = await s
      .from('herd_players')
      .upsert(players.map((p) => ({ id: p.id, game_code: code, name: p.name, score: p.score + (points[p.id] ?? 0) })))
    if (scores.error) {
      // Body sa nezapísali, preto nárok vráť, aby ich opakované kliknutie ešte pripísalo.
      await s.from('herd_rounds').update({ settings: round.settings }).eq('id', round.id).eq('status', 'locked')
      throw scores.error
    }

    const updated = Object.fromEntries(
      players.map((p) => [p.id, nextStats(stats[p.id], given.has(p.id), given.get(p.id)?.answer === correct)]),
    )
    const { error } = await s.from('herd_games').update({ settings: { ...(game.settings ?? {}), stats: updated } }).eq('code', code)
    // Štatistika je len ozdoba. Body sú už zapísané, hru kvôli nej nezastavíme.
    if (error) console.error('[herd-vote] stats', error)
  }

  if (await moveRound(s, round, { status: 'results' })) await publish(code, { type: 'round:results' })
  return NextResponse.json({ ok: true })
})
