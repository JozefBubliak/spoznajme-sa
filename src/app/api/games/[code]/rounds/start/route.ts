// Vyberie otázky kola a ukáže prvú. Odpoveď zámerne neobsahuje otázku ani riešenie.
import { NextResponse } from 'next/server'
import { fail, hostRoute, publish, type RoundRow } from '../../../_host'
import { ensureActiveRun, isUsageStorageUnavailable } from '../../_runs'
import { pickQuestions } from '@/lib/herdvote/rules'

export const dynamic = 'force-dynamic'

export const POST = hostRoute(async ({ s, code, userId, game }, body) => {
  if (game.phase !== 'round_setup' && game.phase !== 'playing') return fail('WRONG_STATE', 409)

  const { data, error } = await s
    .from('herd_rounds')
    .select('id, idx, status, category, count, settings')
    .eq('game_code', code)
  if (error) throw error
  const rounds = (data ?? []) as RoundRow[]
  const round = rounds.find((r) => r.idx === body.index)
  if (!round || round.status !== 'ready') return fail('WRONG_STATE', 409)
  if (rounds.length < (game.total_rounds ?? 0) || rounds.some((r) => !['ready', 'finished'].includes(r.status))) {
    return fail('WRONG_STATE', 409)
  }

  const run = await ensureActiveRun(s, code, userId)
  const [all, used] = await Promise.all([
    s.from('herd_questions').select('id').eq('category_id', round.category).eq('classic', true).or('locale.is.null,locale.ilike.sk%'),
    run.id
      ? s.from('herd_question_usage').select('question_id').eq('run_id', run.id).eq('category_id', round.category)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (all.error) throw all.error
  if (used.error && !isUsageStorageUnavailable(used.error)) throw used.error

  const questions = pickQuestions(
    (all.data ?? []).map((q) => q.id as string),
    new Set((used.data ?? []).map((u) => u.question_id as string)),
    round.count,
  )
  if (!questions.length) return fail('NOT_ENOUGH_QUESTIONS', 409)

  // Hra sa spustí len raz a len z nastavenia. Súbežná zmena nastavenia potom neprejde.
  const { data: opened, error: gameErr } = await s
    .from('herd_games')
    .update({ phase: 'playing', active_round_index: round.idx })
    .eq('code', code)
    .eq('phase', game.phase)
    .select('code')
  if (gameErr) throw gameErr
  if (!opened?.length) return fail('WRONG_STATE', 409)

  const { data: started, error: startErr } = await s
    .from('herd_rounds')
    .update({ settings: { ...round.settings, questions }, status: 'shown', q_index: 0, count: questions.length, timer_deadline: null })
    .eq('id', round.id)
    .eq('status', 'ready')
    .select('id')
  if (startErr || !started?.length) {
    // Kolo sa nespustilo. Ak nebeží ani iné, vráť hru do nastavenia, aby neuviazla.
    if (game.phase === 'round_setup') {
      const { count } = await s.from('herd_rounds').select('id', { count: 'exact', head: true }).eq('game_code', code).neq('status', 'ready')
      if (count === 0) await s.from('herd_games').update({ phase: 'round_setup' }).eq('code', code).eq('phase', 'playing')
    }
    if (startErr) throw startErr
    return fail('WRONG_STATE', 409)
  }

  if (run.id) {
    const { error: usageErr } = await s.from('herd_question_usage').upsert(
      questions.map((question_id) => ({
        owner_id: userId, game_code: code, run_id: run.id, category_id: round.category, round_id: round.id, question_id,
      })),
      { onConflict: 'run_id,question_id' },
    )
    // Evidencia len bráni opakovaniu otázok, hru kvôli nej nezastavíme.
    if (usageErr) console.warn('[herd-vote] question usage', usageErr.message)
  }

  await publish(code, { type: 'question:show' })
  return NextResponse.json({ ok: true })
})
