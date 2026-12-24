// Rozohrané hry prihláseného moderátora a či má plnú hru, alebo len skúšobnú.
import { NextResponse } from 'next/server'
import { getSession } from '../_session'
import { fail } from '../_host'
import { hostAccess } from '../_access'
import { supabaseServer } from '@/integrations/supabase/server'

export const dynamic = 'force-dynamic'

const EMPTY_LOBBY_MS = 6 * 60 * 60 * 1000
const FORGOTTEN_MS = 7 * 24 * 60 * 60 * 1000

export async function GET() {
  try {
    const session = await getSession()
    if (!session) return fail('UNAUTHORIZED', 401)

    const s = supabaseServer()
    const [{ access, trialCode }, { data, error }] = await Promise.all([hostAccess(s, session.user), s
      .from('herd_games')
      .select('code, phase, created_at, herd_players(count)')
      .eq('owner_id', session.user.id)
      .in('phase', ['lobby', 'config', 'round_setup', 'playing'])
      .gt('created_at', new Date(Date.now() - FORGOTTEN_MS).toISOString())
      .order('created_at', { ascending: false })
      .limit(20)])
    if (error) throw error

    const games = (data ?? [])
      .map((g) => ({
        code: g.code as string,
        phase: g.phase as string,
        playerCount: (g.herd_players as unknown as { count: number }[])?.[0]?.count ?? 0,
        createdAt: g.created_at as string,
      }))
      .filter((g) => g.phase !== 'lobby' || g.playerCount > 0 || Date.now() - Date.parse(g.createdAt) < EMPTY_LOBBY_MS)
    return NextResponse.json({ games, access, trialCode })
  } catch (err) {
    console.error('[herd-vote] active games', err)
    return fail('SERVER', 500)
  }
}
