// Ako často si klient vypýta stav hry. Zmeny chodia hneď cez Realtime, toto je len
// záloha. Každý dopyt je jedno volanie serverovej funkcie (limit na Verceli).
const IDLE_AFTER_MS = 10 * 60 * 1000
const FORGOTTEN_AFTER_MS = 60 * 60 * 1000

export function nextPollDelay(input: {
  phase?: string
  hidden: boolean
  idleMs: number
  /** Realtime je pripojený a správy preukázateľne chodia. */
  live: boolean
}): number | null {
  // Skrytá alebo zabudnutá obrazovka nepotrebuje nič; po návrate sa stav načíta hneď.
  if (input.hidden || input.idleMs >= FORGOTTEN_AFTER_MS) return null
  if (input.phase === 'final') return input.live ? 60_000 : 20_000
  if (input.idleMs >= IDLE_AFTER_MS) return input.live ? 60_000 : 30_000
  if (input.live) return 15_000
  return input.phase === 'playing' ? 2_000 : 4_000
}
