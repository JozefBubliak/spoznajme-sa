// Uloží nastavenie jedného kola.
import { NextResponse } from 'next/server'
import { fail, hostRoute } from '../../../_host'
import { clampInt, isUuid, LIMITS, sanitizeScoring } from '@/lib/herdvote/rules'

export const dynamic = 'force-dynamic'

export const POST = hostRoute(async ({ s, code, game }, body) => {
  if (game.phase !== 'round_setup') return fail('WRONG_STATE', 409)
  const { index, categoryId } = body
  if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= (game.total_rounds ?? 0) || !isUuid(categoryId)) {
    return fail('BAD_INPUT')
  }

  const { count: available, error: countErr } = await s
    .from('herd_questions')
    .select('id', { count: 'exact', head: true })
    .eq('category_id', categoryId)
    .eq('classic', true)
    .or('locale.is.null,locale.ilike.sk%')
  if (countErr) throw countErr
  if (!available) return fail('NOT_ENOUGH_QUESTIONS')

  const scoring = sanitizeScoring(body.scoring)
  const questions = Math.min(available, clampInt(body.questions, 1, LIMITS.questions, 5))
  const { error } = await s.from('herd_rounds').upsert(
    {
      game_code: code,
      idx: index,
      category: categoryId,
      count: questions,
      question_seconds: clampInt(body.questionSeconds, LIMITS.minSeconds, LIMITS.maxSeconds, 30),
      scoring_mode: scoring.mode === 'classic' ? 'simple' : 'weighted',
      settings: { scoring },
      status: 'ready',
      q_index: 0,
    },
    { onConflict: 'game_code,idx' },
  )
  if (error) throw error
  return NextResponse.json({ ok: true, questions })
})
