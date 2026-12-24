import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'

// Id hráčov vidia všetci v rebríčku, preto samotné id nesmie stačiť na odpovedanie.
// Token aj kód na návrat sa dajú kedykoľvek dopočítať, takže netreba stĺpec v databáze.
function sign(kind: string, code: string, playerId: string): Buffer {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
  if (!secret) throw new Error('Missing server secret')
  return createHmac('sha256', secret).update(`herd-vote:${kind}:${code}:${playerId}`).digest()
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export function playerToken(code: string, playerId: string): string {
  return sign('token', code, playerId).toString('base64url')
}

export function isPlayerToken(code: string, playerId: string, token: unknown): boolean {
  return typeof token === 'string' && same(token, playerToken(code, playerId))
}

/** Šesťmiestny kód, ktorým sa hráč vráti z iného telefónu. Vidí ho on a moderátor. */
export function playerPin(code: string, playerId: string): string {
  return String(sign('pin', code, playerId).readUInt32BE(0) % 1_000_000).padStart(6, '0')
}

export function isPlayerPin(code: string, playerId: string, pin: unknown): boolean {
  return same(String(pin ?? '').replace(/\D/g, ''), playerPin(code, playerId))
}
