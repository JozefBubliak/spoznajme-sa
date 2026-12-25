// POST /api/games → { gameCode }. Každá hra dostane nový náhodný kód.
// Bez platby vznikne najviac jedna skúšobná hra, a to len na výslovné { trial: true }.
import { randomInt } from 'node:crypto'
import { NextResponse } from 'next/server'
import { getSession } from './_session'
import { fail, readBody, type Db } from './_host'
import { ensureActiveRun } from './[code]/_runs'
import { supabaseServer } from '@/integrations/supabase/server'
import { claimTrial, hostAccess, releaseTrial } from './_access'

export const dynamic = 'force-dynamic'

// Bez 0/O/1/I/L, aby sa kód dal bez omylu prečítať z plátna alebo nadiktovať.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const KEEP_FINISHED_MS = 24 * 60 * 60 * 1000

const randomCode = () => Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')

/** Mená a odpovede zo skončených hier držíme len deň, aby si výsledky stihli pozrieť všetci. */
async function forgetOldPlayers(s: Db, ownerId: string) {
  const { data } = await s
    .from('herd_games')
    .select('code')
    .eq('owner_id', ownerId)
    .eq('phase', 'final')
    .lt('created_at', new Date(Date.now() - KEEP_FINISHED_MS).toISOString())
    .order('created_at', { ascending: false })
    .limit(50)
  const codes = (data ?? []).map((g) => g.code as string)
  if (!codes.length) return
  await s.from('herd_answers').delete().in('game_code', codes)
  await s.from('herd_players').delete().in('game_code', codes)
}

export async function POST(req: Request) {
  try {
    const session = await getSession()
    if (!session) return fail('UNAUTHORIZED', 401)
    const body = await readBody(req)
    const s = supabaseServer()

    // Kto má zaplatené, k skúšobnej hre sa vôbec nedostane a nič si neminie.
    const { access, trialCode } = await hostAccess(s, session.user)
    if (access === 'trial-open') return NextResponse.json({ gameCode: trialCode, resumed: true })
    if (access === 'used') return fail('TRIAL_USED', 402)
    const trial = access === 'trial'
    if (trial) {
      if (body.trial !== true) return fail('NO_ACCESS', 402)
      if (!(await claimTrial(s, session.user.id))) {
        const now = await hostAccess(s, session.user)
        return now.trialCode ? NextResponse.json({ gameCode: now.trialCode, resumed: true }) : fail('TRIAL_BUSY', 409)
      }
    }

    for (let attempt = 0; attempt < 8; attempt++) {
      const code = randomCode()
      const { error } = await s.from('herd_games').insert({
        code,
        owner_id: session.user.id,
        phase: 'lobby',
        total_rounds: 0,
        active_round_index: 0,
        lobby_locked: false,
        ...(trial ? { settings: { trial: true } } : {}),
      })
      if (error?.code === '23505') continue // kód je obsadený, skús iný
      if (error) {
        if (trial) await releaseTrial(s, session.user.id)
        throw error
      }

      // Evidencia použitých otázok nie je dôvod zahodiť hotovú hru. Doplní sa pri štarte kola.
      await ensureActiveRun(s, code, session.user.id).catch((err) => console.error('[herd-vote] run', err))
      await forgetOldPlayers(s, session.user.id).catch((err) => console.error('[herd-vote] cleanup', err))
      return NextResponse.json({ gameCode: code })
    }
    if (trial) await releaseTrial(s, session.user.id)
    throw new Error('Could not allocate a free game code')
  } catch (err) {
    console.error('[herd-vote] create game', err)
    return fail('SERVER', 500)
  }
}
