'use client'
// Spojenie obrazovky s hrou: načítanie stavu, správy naživo, záložné dopytovanie, výpadky.
import { useCallback, useEffect, useRef, useState } from 'react'
import { subscribeToGame } from '@/lib/realtime/client'
import type { HerdEvent } from '@/lib/realtime/types'
import { nextPollDelay } from '@/lib/pollDelay'
import type { GameLevel, PlayerStats } from '@/lib/herdvote/rules'

export type Phase = 'lobby' | 'config' | 'round_setup' | 'playing' | 'final'
export type RoundStatus = 'ready' | 'shown' | 'running' | 'locked' | 'results' | 'finished'

export interface Player { id: string; name: string; score: number; rank: number; pin?: string }
export interface RoundInfo {
  id: string; idx: number; status: RoundStatus
  q_index: number; count: number
  timer_deadline: string | null
  question_seconds: number
}
export interface QuestionInfo {
  id: string; text: string
  a: string; b: string; c: string; d: string
  correct: string | null
  funFact?: string | null
  qIndex: number; total: number
}
export interface GameState {
  code: string; phase: Phase
  lobby_locked: boolean; total_rounds: number
  isOwner: boolean; playerCount: number
  /** Len pre moderátora mimo hrania: plná hra, skúšobná, alebo bez nároku. */
  level?: GameLevel
  players: Player[]; myPlayer: Player | null; myStats: PlayerStats | null
  forPlayer: string | null; serverNow: number
  round?: RoundInfo; rounds?: RoundInfo[]; question?: QuestionInfo
  answerStats?: Record<string, number>
  answeredCount?: number; myAnswer?: string | null
}
export interface PlayerSession { id: string; name: string; token: string; pin: string }

// ─── Hodiny servera ───────────────────────────────────────────────────────────
// Telefóny mávajú hodiny posunuté aj o desiatky sekúnd. Odpočet preto beží podľa servera.
let clockOffset = 0
let bestRoundTrip = Infinity
export const serverTime = () => Date.now() + clockOffset
function syncClock(serverNow: number, sentAt: number) {
  const trip = Date.now() - sentAt
  if (trip > bestRoundTrip * 1.5) return
  bestRoundTrip = Math.min(bestRoundTrip, trip)
  clockOffset = serverNow + trip / 2 - Date.now()
}

// ─── Volanie API ──────────────────────────────────────────────────────────────

type ApiResult = { error?: string } & Record<string, any>

/** Nikdy nevyhodí výnimku: výpadok siete je pre obrazovku obyčajná chyba, nie zaseknuté tlačidlo. */
export async function api(path: string, body: unknown = {}): Promise<ApiResult> {
  try {
    const r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    })
    const data = await r.json().catch(() => null)
    if (r.ok && data) return data
    return { ...(data ?? {}), error: data?.error ?? 'SERVER' }
  } catch {
    return { error: 'NETWORK' }
  }
}

// ─── Pamäť zariadenia ─────────────────────────────────────────────────────────

export const memory = {
  get<T>(key: string): T | null {
    try { return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null } catch { return null }
  },
  set(key: string, value: unknown) {
    try {
      if (value === null) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify(value))
    } catch { /* súkromný režim: hra ide ďalej, len si nič nezapamätá */ }
  },
}
const playerKey = (code: string) => `herd-session-${code}`
const hostKey = (code: string) => `herd-host-${code}`

// ─── Hook ─────────────────────────────────────────────────────────────────────

const PLAYER_JOIN_THROTTLE = 6000

export function useGame(code: string) {
  const [gs, setGs] = useState<GameState | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [offline, setOffline] = useState(false)
  const [ready, setReady] = useState(false)
  const [session, setSession] = useState<PlayerSession | null>(null)
  const [wasHost, setWasHost] = useState(false)

  const ref = useRef({
    session: null as PlayerSession | null,
    gs: null as GameState | null,
    alive: false,
    stopped: false,
    seq: 0,
    applied: 0,
    fails: 0,
    signature: '',
    changedAt: 0,
    connected: false,
    trusted: true,
    lastEventAt: 0,
    poll: undefined as ReturnType<typeof setTimeout> | undefined,
    event: undefined as ReturnType<typeof setTimeout> | undefined,
    eventDue: Infinity,
  })

  const load = useCallback(async (reason: 'poll' | 'event' | 'user') => {
    const r = ref.current
    if (!r.alive || r.stopped) return
    clearTimeout(r.poll)
    clearTimeout(r.event)
    r.eventDue = Infinity
    const seq = ++r.seq
    const sentAt = Date.now()
    const me = r.session
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(), 10_000)
    try {
      const res = await fetch(`/api/games/${code}/state${me ? `?playerId=${me.id}` : ''}`, {
        cache: 'no-store',
        headers: me ? { 'x-herd-token': me.token } : {},
        signal: timeout.signal,
      })
      if (!r.alive) return
      if (res.status === 404) {
        r.stopped = true
        setNotFound(true)
        return
      }
      if (!res.ok) throw new Error(String(res.status))
      const data = (await res.json()) as GameState
      if (!r.alive || seq < r.applied) return // novší stav už je na obrazovke
      r.applied = seq
      r.fails = 0
      setOffline(false)
      syncClock(data.serverNow, sentAt)

      const signature = JSON.stringify([data.phase, data.lobby_locked, data.playerCount, data.rounds])
      if (signature !== r.signature) {
        // Zmenu našiel až záložný dopyt, hoci mala prísť správou → na správy sa nespoliehaj.
        if (reason === 'poll' && r.signature && r.connected && Date.now() - r.lastEventAt > PLAYER_JOIN_THROTTLE + 2000) r.trusted = false
        r.signature = signature
        r.changedAt = Date.now()
      }

      // Uložené pripojenie, ktoré server nepozná, zahoď a ponúkni nový vstup.
      if (me && data.forPlayer === me.id && !data.myPlayer && r.session === me) {
        r.session = null
        setSession(null)
        memory.set(playerKey(code), null)
      }
      if (data.isOwner) { memory.set(hostKey(code), true); setWasHost(true) }
      r.gs = data
      setGs(data)
    } catch {
      if (r.alive && ++r.fails >= 2) setOffline(true)
    } finally {
      clearTimeout(timer)
      if (r.alive && !r.stopped && seq === r.seq) {
        const delay = nextPollDelay({
          phase: r.gs?.phase,
          hidden: document.visibilityState === 'hidden',
          idleMs: Date.now() - r.changedAt,
          live: r.connected && r.trusted && r.fails === 0,
        })
        clearTimeout(r.poll)
        if (delay !== null) r.poll = setTimeout(() => load('poll'), delay)
      }
    }
  }, [code])

  /** Viac správ naraz spojí do jedného načítania. */
  const loadSoon = useCallback((ms: number) => {
    const r = ref.current
    const due = Date.now() + ms
    if (due >= r.eventDue) return
    clearTimeout(r.event)
    r.eventDue = due
    r.event = setTimeout(() => load('event'), ms)
  }, [load])

  useEffect(() => {
    if (!code) return
    const r = ref.current
    r.alive = true
    r.stopped = false
    r.changedAt = Date.now()
    r.session = memory.get<PlayerSession>(playerKey(code))
    setSession(r.session)
    setWasHost(!!memory.get(hostKey(code)))
    setReady(true)
    void load('user')

    const onEvent = (event: HerdEvent) => {
      r.lastEventAt = Date.now()
      r.trusted = true
      if (document.visibilityState === 'hidden') return // po návrate sa načíta celý stav
      if (event.type === 'answer:count') {
        setGs((prev) =>
          prev?.round && prev.round.id === event.roundId && prev.round.q_index === event.qIndex && event.count > (prev.answeredCount ?? 0)
            ? { ...prev, answeredCount: event.count }
            : prev,
        )
        return
      }
      const host = !!r.gs?.isOwner
      if (event.type === 'player:joined') loadSoon(host ? 700 : PLAYER_JOIN_THROTTLE)
      else loadSoon(host ? 400 : Math.random() * 300) // hráči sa rozložia, aby neprišli naraz
    }
    const unsubscribe = subscribeToGame(code, onEvent, (connected) => {
      const lost = r.connected && !connected
      r.connected = connected
      // Čo sa stalo počas výpadku, správou nepríde. Stav treba načítať.
      if (lost || (connected && r.gs)) loadSoon(200)
    })

    const wake = () => { r.changedAt = Date.now(); void load('user') }
    const onVisible = () => {
      if (document.visibilityState === 'visible') wake()
      else clearTimeout(r.poll)
    }
    const onTouch = () => { if (Date.now() - r.changedAt > 10 * 60_000) wake() }
    const onOffline = () => setOffline(true)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', wake)
    window.addEventListener('offline', onOffline)
    window.addEventListener('pointerdown', onTouch)
    return () => {
      r.alive = false
      clearTimeout(r.poll)
      clearTimeout(r.event)
      r.eventDue = Infinity
      unsubscribe()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', wake)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('pointerdown', onTouch)
    }
  }, [code, load, loadSoon])

  const join = useCallback((s: PlayerSession) => {
    memory.set(playerKey(code), s)
    ref.current.session = s
    setSession(s)
    void load('user')
  }, [code, load])

  const refresh = useCallback(() => load('user'), [load])

  return { gs, notFound, offline, loading: !ready || (!gs && !notFound), session, wasHost, join, refresh }
}
