// POST /api/games → { gameCode }. Každá hra dostane nový náhodný kód.
import { randomInt } from 'node:crypto'
import { NextResponse } from 'next/server'
import { getSession } from './_session'
import { fail, type Db } from './_host'
import { ensureActiveRun } from './[code]/_runs'
import { supabaseServer } from '@/integrations/supabase/server'
import { checkAccess } from '@/lib/access-server'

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

export async function POST() {
  try {
    const session = await getSession()
    if (!session) return fail('UNAUTHORIZED', 401)
    // Platobná brána na stránke sa dá obísť, preto prístup overuje aj server.
    if ((await checkAccess('herd-vote')) !== 'granted') return fail('NO_ACCESS', 402)

    const s = supabaseServer()
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = randomCode()
      const { error } = await s.from('herd_games').insert({
        code,
        owner_id: session.user.id,
        phase: 'lobby',
        total_rounds: 0,
        active_round_index: 0,
        lobby_locked: false,
      })
      if (error?.code === '23505') continue // kód je obsadený, skús iný
      if (error) throw error

      await ensureActiveRun(s, code, session.user.id)
      await forgetOldPlayers(s, session.user.id).catch((err) => console.error('[herd-vote] cleanup', err))
      return NextResponse.json({ gameCode: code })
    }
    throw new Error('Could not allocate a free game code')
  } catch (err) {
    console.error('[herd-vote] create game', err)
    return fail('SERVER', 500)
  }
}
