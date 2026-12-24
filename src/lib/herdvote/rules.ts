// Pravidlá Herd Vote bez servera a bez databázy, aby sa dali testovať samostatne.
import type { ScoringClassic, ScoringPodium } from './store'

export const LIMITS = {
  players: 50,
  rounds: 20,
  questions: 20,
  minSeconds: 5,
  maxSeconds: 120,
  nameLength: 30,
  points: 100,
  /** Rezerva na pomalú sieť po vypršaní času. */
  answerGraceMs: 1000,
} as const

/** Skúšobná hra zadarmo: jedno krátke kolo, asi 5 minút. Hráčov smie byť rovnako ako v plnej hre. */
export const TRIAL_LIMITS = { rounds: 1, questions: 5 } as const

/** none = hra bez platby aj bez skúšobného nároku (staršia hra): dohrať sa dá, nastaviť novú nie. */
export type GameLevel = 'full' | 'trial' | 'none'

export function gameLevel(paid: boolean, trial: boolean): GameLevel {
  return paid ? 'full' : trial ? 'trial' : 'none'
}

export function sizeLimits(level: GameLevel): { rounds: number; questions: number } {
  return level === 'full' ? { rounds: LIMITS.rounds, questions: LIMITS.questions } : TRIAL_LIMITS
}

export type Letter = 'A' | 'B' | 'C' | 'D'

export function isLetter(value: unknown): value is Letter {
  return value === 'A' || value === 'B' || value === 'C' || value === 'D'
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
}

/** Kód z obrazovky alebo zo správy: medzery, pomlčky a malé písmená nevadia. */
export function normalizeCode(raw: unknown): string {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
}

export function normalizeName(raw: unknown): string {
  const clean = String(raw ?? '')
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}]/gu, (ch) => (ch === '\u200d' ? ch : ' '))
    .replace(/\s+/g, ' ')
    .trim()
  return [...clean].slice(0, LIMITS.nameLength).join('').trim()
}

/** „Jano“ a „ JANO “ sú v jednej hre to isté meno. */
export function nameKey(name: string): string {
  return normalizeName(name).toLocaleLowerCase('sk')
}

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' || (typeof value === 'string' && value.trim() !== '') ? Number(value) : NaN
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.round(n)))
}

const points = (value: unknown, fallback: number) => clampInt(value, -LIMITS.points, LIMITS.points, fallback)

export function sanitizeScoring(raw: unknown): ScoringClassic | ScoringPodium {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  if (r.mode === 'podium') {
    const tiers = Array.isArray(r.tiers) ? r.tiers.slice(0, 10).map((t) => points(t, 0)) : []
    return {
      mode: 'podium',
      tiers: tiers.length ? tiers : [5, 3, 1],
      incorrect: points(r.incorrect, 0),
      none: points(r.none, 0),
    }
  }
  return {
    mode: 'classic',
    correct: points(r.correct, 1),
    incorrect: points(r.incorrect, 0),
    none: points(r.none, 0),
    speedBonus: clampInt(r.speedBonus, 0, LIMITS.points, 0),
  }
}

export type JoinDecision = 'ok' | 'LOBBY_LOCKED' | 'GAME_OVER' | 'GAME_FULL'

/** Nový hráč smie vstúpiť, kým moderátor nezavrel vstup (aj počas hry, ak ho znova otvoril). */
export function joinDecision(game: { phase: string | null; lobby_locked: boolean | null }, playerCount: number): JoinDecision {
  if (game.phase === 'final') return 'GAME_OVER'
  if (game.lobby_locked) return 'LOBBY_LOCKED'
  if (playerCount >= LIMITS.players) return 'GAME_FULL'
  return 'ok'
}

export type AnswerDecision = 'ok' | 'ROUND_CLOSED' | 'TIME_UP'

export function answerDecision(
  round: { status: string | null; q_index: number | null; timer_deadline: string | null } | null | undefined,
  qIndex: number,
  now: number,
): AnswerDecision {
  if (!round || round.status !== 'running' || (round.q_index ?? 0) !== qIndex) return 'ROUND_CLOSED'
  if (round.timer_deadline && now > new Date(round.timer_deadline).getTime() + LIMITS.answerGraceMs) return 'TIME_UP'
  return 'ok'
}

/** Rovnaké body = rovnaké miesto (1., 1., 3.). Pri zhode rozhoduje o poradí v zozname čas vstupu. */
export function rankPlayers<T extends { score: number }>(players: T[]): (T & { rank: number })[] {
  const sorted = players.map((p, i) => ({ p, i })).sort((a, b) => b.p.score - a.p.score || a.i - b.i)
  let rank = 0
  return sorted.map(({ p }, i) => {
    if (i === 0 || p.score !== sorted[i - 1].p.score) rank = i + 1
    return { ...p, rank }
  })
}

/** Najprv nepoužité otázky; ak sa minú, doplní už použité, aby hra nikdy neuviazla. */
export function pickQuestions(all: string[], used: Set<string>, count: number, random: () => number = Math.random): string[] {
  const shuffle = (items: string[]) => {
    const copy = [...items]
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[copy[i], copy[j]] = [copy[j], copy[i]]
    }
    return copy
  }
  const fresh = shuffle(all.filter((id) => !used.has(id)))
  const seen = shuffle(all.filter((id) => used.has(id)))
  return [...fresh, ...seen].slice(0, Math.max(0, count))
}

export type PlayerStats = { correct: number; answered: number; total: number; streak: number; best: number }

export const EMPTY_STATS: PlayerStats = { correct: 0, answered: 0, total: 0, streak: 0, best: 0 }

export function nextStats(prev: PlayerStats | undefined, answered: boolean, correct: boolean): PlayerStats {
  const p = prev ?? EMPTY_STATS
  const streak = correct ? p.streak + 1 : 0
  return {
    correct: p.correct + (correct ? 1 : 0),
    answered: p.answered + (answered ? 1 : 0),
    total: p.total + 1,
    streak,
    best: Math.max(p.best, streak),
  }
}

/** 1 hráč, 2 hráči, 5 hráčov */
export function plural(n: number, one: string, few: string, many: string): string {
  return `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`
}
