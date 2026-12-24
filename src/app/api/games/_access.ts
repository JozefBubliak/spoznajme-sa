import 'server-only'
import { userHasAccess } from '@/lib/access-server'
import { gameLevel, type GameLevel } from '@/lib/herdvote/rules'
import type { Db } from './_host'

/**
 * Jedna skúšobná hra na účet. Nárok je riadok v user_entitlements, kde databáza
 * dovolí len jeden na účet a produkt. Súbežné požiadavky preto nikdy nezískajú dve hry.
 */
const TRIAL = 'herd-vote-trial'

export type HostUser = { id: string; email?: string | null }
export type HostAccess = 'full' | 'trial' | 'trial-open' | 'used'

/** Platba sa overuje vždy nanovo: kto si hru kúpi počas skúšobnej, má ju hneď plnú. */
export async function levelOf(user: HostUser, settings: { trial?: boolean } | null): Promise<GameLevel> {
  return gameLevel(await userHasAccess(user, 'herd-vote'), settings?.trial === true)
}

async function trialGame(s: Db, userId: string): Promise<{ code: string; phase: string } | null> {
  const { data, error } = await s
    .from('herd_games')
    .select('code, phase')
    .eq('owner_id', userId)
    .eq('settings->>trial', 'true')
    .limit(1)
  if (error) throw error
  return (data?.[0] as { code: string; phase: string } | undefined) ?? null
}

export async function hostAccess(s: Db, user: HostUser): Promise<{ access: HostAccess; trialCode?: string }> {
  if (await userHasAccess(user, 'herd-vote')) return { access: 'full' }
  const game = await trialGame(s, user.id)
  if (game) return game.phase === 'final' ? { access: 'used' } : { access: 'trial-open', trialCode: game.code }
  const { data: claim, error } = await s.from('user_entitlements').select('id').eq('user_id', user.id).eq('product_slug', TRIAL).maybeSingle()
  if (error) throw error
  return { access: claim ? 'used' : 'trial' }
}

/** true = nárok patrí tejto požiadavke a smie založiť hru. */
export async function claimTrial(s: Db, userId: string): Promise<boolean> {
  const { error } = await s.from('user_entitlements').insert({ user_id: userId, product_slug: TRIAL, access_level: 'free' })
  if (error && error.code !== '23505') throw error
  return !error
}

/** Hru sa nepodarilo založiť, nárok teda ostáva nevyužitý. */
export async function releaseTrial(s: Db, userId: string) {
  const { error } = await s.from('user_entitlements').delete().eq('user_id', userId).eq('product_slug', TRIAL)
  if (error) console.error('[herd-vote] release trial', error)
}
