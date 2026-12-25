import { describe, expect, it } from '@jest/globals'
import {
  TRIAL_LIMITS, answerDecision, clampInt, gameLevel, joinDecision, nameKey, nextStats, normalizeCode, normalizeName,
  pickQuestions, plural, rankPlayers, sanitizeScoring, sizeLimits,
} from '../rules'
import { calculateRoundScores } from '../scoring'
import { errorMessage } from '../messages'
import { herdTexts } from '../texts'

describe('vstup do hry', () => {
  it('kód znesie medzery, pomlčky a malé písmená', () => {
    expect(normalizeCode(' ab-12 cd ')).toBe('AB12CD')
    expect(normalizeCode(undefined)).toBe('')
  })
  it('meno očistí, skráti a porovná bez ohľadu na veľkosť písmen', () => {
    expect(normalizeName('  Jano \n  Veľký ')).toBe('Jano Veľký')
    expect(normalizeName('\u202e\u200b')).toBe('')
    expect([...normalizeName('🐂'.repeat(50))]).toHaveLength(30)
    expect(nameKey('ŽOFKA')).toBe(nameKey(' žofka '))
  })
  it('rozhodne, kto ešte smie vstúpiť', () => {
    expect(joinDecision({ phase: 'lobby', lobby_locked: false }, 0)).toBe('ok')
    expect(joinDecision({ phase: 'playing', lobby_locked: false }, 3)).toBe('ok')
    expect(joinDecision({ phase: 'playing', lobby_locked: true }, 3)).toBe('LOBBY_LOCKED')
    expect(joinDecision({ phase: 'final', lobby_locked: false }, 3)).toBe('GAME_OVER')
    expect(joinDecision({ phase: 'lobby', lobby_locked: false }, 50)).toBe('GAME_FULL')
  })
})

describe('prijatie odpovede', () => {
  const deadline = '2026-12-24T18:00:30.000Z'
  const at = Date.parse(deadline)
  const round = { status: 'running', q_index: 2, timer_deadline: deadline }
  it('prijme odpoveď v čase a s krátkou rezervou na sieť', () => {
    expect(answerDecision(round, 2, at - 5000)).toBe('ok')
    expect(answerDecision(round, 2, at + 900)).toBe('ok')
    expect(answerDecision(round, 2, at + 1100)).toBe('TIME_UP')
  })
  it('odmietne inú otázku a neotvorené kolo', () => {
    expect(answerDecision(round, 1, at - 5000)).toBe('ROUND_CLOSED')
    expect(answerDecision({ ...round, status: 'shown' }, 2, at - 5000)).toBe('ROUND_CLOSED')
    expect(answerDecision({ ...round, status: 'locked' }, 2, at - 5000)).toBe('ROUND_CLOSED')
    expect(answerDecision(null, 0, at)).toBe('ROUND_CLOSED')
  })
})

describe('nastavenie od moderátora', () => {
  it('čísla drží v rozumných hraniciach', () => {
    expect(clampInt(999, 5, 120, 30)).toBe(120)
    expect(clampInt('abc', 5, 120, 30)).toBe(30)
    expect(clampInt(NaN, 5, 120, 30)).toBe(30)
    expect(clampInt('', 5, 120, 30)).toBe(30)
  })
  it('bodovanie nikdy nepustí ďalej nezmysel', () => {
    expect(sanitizeScoring(null)).toEqual({ mode: 'classic', correct: 1, incorrect: 0, none: 0, speedBonus: 0 })
    expect(sanitizeScoring({ mode: 'podium', tiers: [1e9, 'x'] })).toEqual({ mode: 'podium', tiers: [100, 0], incorrect: 0, none: 0 })
    expect(sanitizeScoring({ mode: 'podium', tiers: [] })).toMatchObject({ tiers: [5, 3, 1] })
    expect(sanitizeScoring({ mode: 'classic', speedBonus: -5, incorrect: -1 })).toMatchObject({ speedBonus: 0, incorrect: -1 })
  })
})

describe('bodovanie', () => {
  const T = 1_000_000
  const a = (playerId: string, answer: 'A' | 'B', ts: number) => ({ playerId, answer, ts, roundId: 'r', qIndex: 0 })
  it('klasické: základ, rýchlosť, séria a body za mlčanie', () => {
    const scores = calculateRoundScores(
      [a('rychly', 'A', T), a('pomaly', 'A', T + 30_000), a('zle', 'B', T)], 'A', 'r', 0,
      { mode: 'classic', correct: 10, incorrect: -2, none: -1, speedBonus: 4 },
      { allPlayerIds: ['rychly', 'pomaly', 'zle', 'ticho'], deadlineMs: T + 30_000, durationMs: 30_000, streakByPlayer: { rychly: 9 } },
    )
    expect(scores).toEqual({ rychly: 10 + 4 + 5, pomaly: 10, zle: -2, ticho: -1 })
  })
  it('poradové: podľa rýchlosti správnych odpovedí', () => {
    const scores = calculateRoundScores(
      [a('p3', 'A', 30), a('p1', 'A', 10), a('zle', 'B', 1), a('p2', 'A', 20), a('p4', 'A', 40)], 'A', 'r', 0,
      { mode: 'podium', tiers: [5, 3, 1], incorrect: 0, none: 0 }, { allPlayerIds: ['ticho'] },
    )
    expect(scores).toEqual({ p1: 5, p2: 3, p3: 1, p4: 1, zle: 0, ticho: 0 })
  })
  it('séria a štatistiky hráča', () => {
    let s = nextStats(undefined, true, true)
    s = nextStats(s, true, true)
    s = nextStats(s, false, false)
    expect(s).toEqual({ correct: 2, answered: 2, total: 3, streak: 0, best: 2 })
  })
  it('rovnaké body znamenajú rovnaké miesto', () => {
    const ranked = rankPlayers([{ id: 'a', score: 3 }, { id: 'b', score: 7 }, { id: 'c', score: 7 }, { id: 'd', score: 0 }])
    expect(ranked.map((p) => [p.id, p.rank])).toEqual([['b', 1], ['c', 1], ['a', 3], ['d', 4]])
  })
})

describe('výber otázok', () => {
  it('najprv nové otázky, použité len keď sa minú', () => {
    const all = ['1', '2', '3', '4']
    expect(pickQuestions(all, new Set(['1', '2']), 2).sort()).toEqual(['3', '4'])
    const more = pickQuestions(all, new Set(['1', '2', '3']), 3)
    expect(more[0]).toBe('4')
    expect(new Set(more).size).toBe(3)
    expect(pickQuestions([], new Set(), 5)).toEqual([])
  })
})

it('texty: skloňovanie a zrozumiteľné chyby', () => {
  expect([1, 3, 5, 0].map((n) => plural(n, 'hráč', 'hráči', 'hráčov'))).toEqual(['1 hráč', '3 hráči', '5 hráčov', '0 hráčov'])
  expect(errorMessage('NAME_TAKEN')).toMatch(/meno/)
  expect(errorMessage('relation "x" does not exist')).toBe(errorMessage('SERVER'))
})

describe('skúšobná a plná hra', () => {
  it('platba má vždy prednosť pred skúšobným nárokom', () => {
    expect([gameLevel(true, true), gameLevel(true, false), gameLevel(false, true), gameLevel(false, false)]).toEqual(['full', 'full', 'trial', 'none'])
  })

  it('len zaplatená hra má plnú dĺžku', () => {
    expect(sizeLimits('full')).toEqual({ rounds: 20, questions: 20 })
    expect(sizeLimits('trial')).toEqual(TRIAL_LIMITS)
    expect(sizeLimits('none')).toEqual(TRIAL_LIMITS)
  })

  it('texty sľubujú presne to, čo server dovolí, v oboch jazykoch', () => {
    const { rounds, questions } = TRIAL_LIMITS
    expect(herdTexts('sk').game.trialBadge).toContain(`${rounds} kolo, ${questions} otázok`)
    expect(herdTexts('en').game.trialBadge).toContain(`${rounds} round, ${questions} questions`)
    expect(errorMessage('TRIAL_USED', 'en')).toContain('€9')
    expect(errorMessage('TRIAL_USED')).toContain('9 €')
    expect(herdTexts('cs')).toBe(herdTexts('sk'))
  })

  it('oba slovníky majú rovnaké kľúče', () => {
    const shape = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(shape) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v
    expect(shape(herdTexts('en'))).toEqual(shape(herdTexts('sk')))
  })
})
