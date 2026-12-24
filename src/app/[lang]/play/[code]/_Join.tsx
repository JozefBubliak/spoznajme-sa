'use client'
// Celá hra na jednej adrese: panel moderátora aj obrazovka hráča.
// Kto je moderátor, určuje server podľa prihlásenia.

import { useState, useEffect, useCallback, useId, useRef } from 'react'
import { Check, Copy, QrCode, Share2, Volume2, VolumeX, WifiOff } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { errorMessage } from '@/lib/herdvote/messages'
import { LIMITS, plural, sizeLimits, type PlayerStats } from '@/lib/herdvote/rules'
import { herdTexts } from '@/lib/herdvote/texts'
import { sfx, haptic, burstConfetti, bigConfetti, nickSuggestions } from './_fx'
import Qr from './_Qr'
import { api, memory, serverTime, useGame, type GameState, type Player, type PlayerSession } from './_useGame'

interface Category { id: string; name: string; question_count: number; icon?: string; group_tag?: string; description_sk?: string | null }

// ─── Helpers ──────────────────────────────────────────────────────────────────

const ANSWER_COLORS = ['hv-answer-a', 'hv-answer-b', 'hv-answer-c', 'hv-answer-d']
const ANSWER_LABELS = ['A', 'B', 'C', 'D']
const ANSWER_ICONS = ['▲', '◆', '●', '■']
const AVATAR_COLORS = [
  'bg-red-600', 'bg-blue-600', 'bg-green-700', 'bg-amber-700',
  'bg-purple-600', 'bg-pink-600', 'bg-teal-700', 'bg-orange-700',
]
const PODIUM_COLORS = ['bg-yellow-400', 'bg-gray-300', 'bg-amber-600']
const PODIUM_HEIGHTS = ['h-32', 'h-24', 'h-20']
const MEDALS = ['🥇', '🥈', '🥉']

const players = (n: number) => plural(n, 'hráč', 'hráči', 'hráčov')
const roundsText = (n: number) => plural(n, 'kolo', 'kolá', 'kôl')
const pointsText = (n: number) => plural(n, 'bod', 'body', 'bodov')

// ─── Shared sub-components ────────────────────────────────────────────────────

function Spinner() {
  return (
    <div role="status" className="flex items-center justify-center h-full min-h-[60vh]">
      <div className="flex flex-col items-center gap-4">
        <div className="w-12 h-12 border-4 border-white/70 border-t-transparent rounded-full animate-spin" />
        <p className="text-white/80 text-sm">Načítavam…</p>
      </div>
    </div>
  )
}

function ErrorNote({ children }: { children: React.ReactNode }) {
  if (!children) return null
  return (
    <div role="alert" className="rounded-xl border border-red-400/50 bg-red-950/80 px-4 py-2.5 text-sm font-semibold text-red-100">
      {children}
    </div>
  )
}

function Message({ icon, title, children }: { icon: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="hv-bg hv-particles flex items-center justify-center text-center p-6">
      <div className="hv-card-glow w-full max-w-sm space-y-4 p-7 animate-fade-in">
        <div aria-hidden className="text-5xl">{icon}</div>
        <h1 className="text-2xl font-black text-white">{title}</h1>
        {children}
      </div>
    </div>
  )
}

function OfflineBanner() {
  return (
    <div role="status" className="fixed inset-x-0 top-12 z-[60] flex items-center justify-center gap-2 bg-amber-400 px-4 py-2 text-center text-sm font-bold text-black">
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
      Spojenie vypadlo. Skúšam to znova, hra ti neutečie.
    </div>
  )
}

/** Číslo, ktoré sa dá pri písaní aj vymazať; hranice sa uplatnia po odchode z poľa. */
function NumberField({ label, hint, value, min, max, onChange, compact }: {
  label: string; hint?: string; value: number; min: number; max: number; onChange: (n: number) => void; compact?: boolean
}) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const input = (
    <input
      id={id}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={draft ?? value}
      aria-describedby={hint ? `${id}-hint` : undefined}
      onChange={e => {
        setDraft(e.target.value)
        const n = Math.round(Number(e.target.value))
        if (e.target.value !== '' && n >= min && n <= max) onChange(n)
      }}
      onBlur={() => {
        const n = Math.round(Number(draft))
        if (draft !== null && draft !== '' && Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)))
        setDraft(null)
      }}
      className={compact ? 'hv-input w-20 px-2 py-2 text-center text-base' : 'hv-input w-full px-3 py-2.5 text-base'}
    />
  )
  if (compact) {
    return (
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="block text-sm font-semibold text-white/90">{label}</label>
          {hint && <p id={`${id}-hint`} className="text-xs hv-text-dim">{hint}</p>}
        </div>
        {input}
      </div>
    )
  }
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-xs hv-text-dim uppercase tracking-widest font-semibold">{label}</label>
      {input}
    </div>
  )
}

// Vypínač zvuku. Prvé ťuknutie zároveň odomkne zvuk v prehliadači.
function MuteButton() {
  const [muted, setMuted] = useState(false)
  useEffect(() => { setMuted(sfx().muted) }, [])
  return (
    <button
      type="button"
      aria-label={muted ? 'Zapnúť zvuk' : 'Vypnúť zvuk'}
      onClick={() => { sfx().unlock(); setMuted(sfx().toggleMuted()) }}
      className="fixed bottom-4 right-4 z-50 w-11 h-11 rounded-full bg-black/60 border border-white/30 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/80 transition"
    >
      {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
    </button>
  )
}

// Krátke „3 · 2 · 1“. Nič neblokuje, odpovede pod ním sa dajú stláčať.
function CountdownFlash({ trigger, reduced }: { trigger: number; reduced: boolean }) {
  const [n, setN] = useState<number | null>(null)
  useEffect(() => {
    if (!trigger) return
    if (reduced) { sfx().go(); haptic('go'); return }
    const timers = [3, 2, 1, 0].map((step, i) => setTimeout(() => {
      setN(step)
      if (step) { sfx().tick(); haptic('tick') } else { sfx().go(); haptic('go') }
    }, i * 550))
    timers.push(setTimeout(() => setN(null), 4 * 550))
    return () => { timers.forEach(clearTimeout); setN(null) }
  }, [trigger, reduced])

  return (
    <AnimatePresence>
      {n !== null && (
        <motion.div
          aria-hidden
          className="fixed inset-0 z-40 flex items-center justify-center pointer-events-none"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        >
          <motion.span
            key={n}
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className={`${n === 0 ? 'text-7xl sm:text-[9rem]' : 'text-[9rem]'} font-black text-white drop-shadow-[0_8px_30px_rgba(0,0,0,0.6)]`}
          >
            {n === 0 ? 'ŠTART' : n}
          </motion.span>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function StreakBadge({ count }: { count: number }) {
  if (count < 2) return null
  return (
    <motion.span
      initial={{ scale: 0.5, rotate: -8 }} animate={{ scale: 1, rotate: 0 }}
      className="inline-flex items-center gap-1 rounded-full bg-black/40 border border-orange-300/60 px-3 py-1 text-sm font-black text-orange-200"
    >
      🔥 {count} v rade
    </motion.span>
  )
}

function FunFactCard({ text }: { text?: string | null }) {
  if (!text) return null
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}
      className="hv-card px-5 py-4 text-center"
    >
      <p className="text-amber-300 text-xs font-black uppercase tracking-widest mb-1">Zaujímavosť na prečítanie</p>
      <p className="text-white text-base leading-relaxed">{text}</p>
    </motion.div>
  )
}

// posun v poradí od minulej otázky
function DeltaTag({ delta }: { delta: number }) {
  if (!delta) return null
  const up = delta > 0
  return (
    <span className={`text-xs font-black tabular-nums ${up ? 'text-green-300' : 'text-red-300'}`}>
      <span className="sr-only">{up ? 'Posun hore o ' : 'Posun dole o '}</span>
      <span aria-hidden>{up ? '▲' : '▼'}</span>{Math.abs(delta)}
    </span>
  )
}

/** Zostávajúce sekundy podľa hodín servera. */
function useRemaining(deadline: string | null | undefined): number | null {
  const [left, setLeft] = useState<number | null>(null)
  useEffect(() => {
    if (!deadline) { setLeft(null); return }
    const tick = () => setLeft(Math.max(0, Math.ceil((Date.parse(deadline) - serverTime()) / 1000)))
    tick()
    const id = setInterval(tick, 250)
    return () => clearInterval(id)
  }, [deadline])
  return left
}

function TimerRing({ remaining, seconds }: { remaining: number; seconds: number }) {
  const pct = seconds > 0 ? Math.max(0, Math.min(1, remaining / seconds)) : 0
  const urgent = remaining <= 5
  const R = 52
  const C = 2 * Math.PI * R

  return (
    <div role="timer" aria-label={`Zostáva ${plural(remaining, 'sekunda', 'sekundy', 'sekúnd')}`} className="relative w-24 h-24 md:w-36 md:h-36">
      <svg aria-hidden viewBox="0 0 120 120" className="w-full h-full -rotate-90">
        <circle cx="60" cy="60" r={R} fill="rgba(0,0,0,0.25)" stroke="rgba(255,255,255,0.25)" strokeWidth="9" />
        <circle
          cx="60" cy="60" r={R} fill="none"
          stroke={urgent ? '#fca5a5' : '#ffffff'} strokeWidth="9" strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - pct)}
          style={{ transition: 'stroke-dashoffset 0.3s linear, stroke 0.3s' }}
        />
      </svg>
      <span aria-hidden className={`absolute inset-0 flex items-center justify-center text-3xl md:text-5xl font-black tabular-nums ${urgent ? 'text-red-200' : 'text-white'}`}>
        {remaining}
      </span>
    </div>
  )
}

function AnswerBtn({
  letter, text, index, selected, correct, locked, onClick
}: { letter: string; text: string; index: number; selected: boolean; correct: string | null; locked: boolean; onClick?: () => void }) {
  const showResult = Boolean(correct)
  const isCorrect = correct === letter
  const isWrong = showResult && selected && !isCorrect

  return (
    <motion.button
      type="button"
      onClick={onClick}
      disabled={locked}
      aria-pressed={selected}
      initial={{ opacity: 0 }}
      animate={
        isCorrect ? { opacity: 1, scale: [1, 1.03, 1] }
          : isWrong ? { opacity: 1, x: [0, -7, 7, -5, 5, 0] }
            : { opacity: showResult && !selected ? 0.45 : locked && !selected ? 0.88 : 1 }
      }
      transition={{ delay: locked ? 0 : index * 0.06, duration: showResult ? 0.5 : 0.25 }}
      whileTap={!locked ? { scale: 0.96 } : undefined}
      className={`
        relative w-full flex items-center gap-3 p-4 md:p-5 rounded-2xl text-left font-black select-none
        min-h-[4.25rem] md:min-h-[5.625rem] text-white shadow-lg outline-none
        focus-visible:ring-4 focus-visible:ring-black
        ${ANSWER_COLORS[index]}
        ${selected || isCorrect ? 'ring-4 ring-white' : ''}
        ${locked ? 'cursor-default' : 'cursor-pointer hover:brightness-110'}
      `}
    >
      <span aria-hidden className="w-8 flex items-center justify-center text-2xl text-white/80 shrink-0">
        {ANSWER_ICONS[index]}
      </span>
      <span className="leading-snug flex-1 min-w-0 break-words text-lg md:text-xl">
        <span className="sr-only">{letter}: </span>{text}
      </span>
      {isCorrect && <span className="text-2xl" role="img" aria-label="Správna odpoveď">✓</span>}
      {isWrong && <span className="text-2xl" role="img" aria-label="Nesprávna odpoveď">✗</span>}
    </motion.button>
  )
}

function initials(name: string) {
  return ([...name.trim()][0] ?? '?').toUpperCase()
}

const rankClass = (rank: number) => (rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : 'default')

function GameLeaderboard({ players: list, highlight, deltas }: { players: Player[]; highlight?: string; deltas?: Record<string, number> }) {
  return (
    <ol className="space-y-2">
      {list.map((p, i) => (
        <motion.li key={p.id} layout
          initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 500, damping: 40 }}
          className={`hv-lb-row ${p.id === highlight ? 'highlight' : ''}`}
        >
          <span className={`hv-lb-rank ${rankClass(p.rank)}`}>{p.rank}</span>
          <span aria-hidden className={`w-9 h-9 rounded-full ${AVATAR_COLORS[i % AVATAR_COLORS.length]} flex items-center justify-center text-white font-black shrink-0`}>
            {initials(p.name)}
          </span>
          <span className="flex-1 min-w-0 font-semibold text-white truncate">{p.name}{p.id === highlight && <span className="text-purple-200"> (ty)</span>}</span>
          {deltas && <DeltaTag delta={deltas[p.id] ?? 0} />}
          <span className="font-black text-purple-200 tabular-nums whitespace-nowrap">{p.score} b</span>
        </motion.li>
      ))}
    </ol>
  )
}

function PlayerList({ players: list }: { players: Player[] }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {list.map((p, i) => (
        <li key={p.id} className="inline-flex max-w-full items-center gap-2 rounded-full bg-white/10 border border-white/15 px-3 py-1.5 text-sm font-bold text-white">
          <span aria-hidden className={`w-7 h-7 shrink-0 rounded-full ${AVATAR_COLORS[i % AVATAR_COLORS.length]} flex items-center justify-center text-xs font-black text-white`}>
            {initials(p.name)}
          </span>
          <span className="truncate">{p.name}</span>
        </li>
      ))}
    </ul>
  )
}

/** Kódy na návrat vidí len moderátor. Zbalené, aby neboli hneď čitateľné na plátne. */
function ReturnCodes({ players: list }: { players: Player[] }) {
  return (
    <details className="hv-card p-4 text-sm text-white">
      <summary className="cursor-pointer font-semibold">Niekomu vypadol telefón?</summary>
      <p className="mt-2 text-white/75">Nech znova otvorí hru, ťukne na „Už hrám, chcem sa vrátiť“ a zadá svoje meno a tento kód. Body mu zostanú.</p>
      <ul className="mt-3 space-y-1">
        {list.map(p => (
          <li key={p.id} className="flex justify-between gap-3">
            <span className="truncate">{p.name}</span>
            <span className="font-mono font-bold tracking-widest">{p.pin}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}

function FinalPodium({ players: list, highlight }: { players: Player[]; highlight?: string }) {
  const top3 = list.slice(0, 3)
  const rest = list.slice(3)
  const podium = top3.length === 3 ? [top3[1], top3[0], top3[2]] : top3

  if (!list.length) {
    return <div className="hv-card p-6 text-center text-white/80">V tejto hre nezostal žiadny hráč.</div>
  }

  return (
    <div className="w-full max-w-3xl space-y-8">
      <div className="flex items-end justify-center gap-3 md:gap-5">
        {podium.map((p, i) => (
          <div key={p.id} className="flex flex-col items-center flex-1 min-w-0 max-w-[15rem] animate-reveal-up" style={{ animationDelay: `${i * 0.12}s` }}>
            <span role="img" aria-label={`${p.rank}. miesto`} className="text-4xl md:text-5xl mb-2">{MEDALS[p.rank - 1]}</span>
            <div className={`hv-card w-full p-3 text-center mb-2 ${p.id === highlight ? 'ring-4 ring-white' : ''}`}>
              <div aria-hidden className={`w-12 h-12 mx-auto mb-2 rounded-full ${AVATAR_COLORS[i % AVATAR_COLORS.length]} flex items-center justify-center text-white font-black text-xl`}>
                {initials(p.name)}
              </div>
              <p className="text-white font-black text-sm md:text-base truncate">{p.name}</p>
              <p className="text-white font-mono text-lg font-black">{p.score} b</p>
            </div>
            <div className={`${PODIUM_COLORS[p.rank - 1]} ${PODIUM_HEIGHTS[p.rank - 1]} w-full rounded-t-2xl shadow-xl shadow-black/15`} />
          </div>
        ))}
      </div>

      {rest.length > 0 && <GameLeaderboard players={rest} highlight={highlight} />}
    </div>
  )
}

// ─── Join Form ────────────────────────────────────────────────────────────────

function JoinForm({ code, gs, onJoined }: { code: string; gs: GameState; onJoined: (s: PlayerSession) => void }) {
  const closed = gs.lobby_locked || gs.phase === 'final'
  const [returning, setReturning] = useState(false)
  const [name, setName] = useState('')
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [nicks, setNicks] = useState<string[]>([])
  useEffect(() => { setNicks(nickSuggestions(3)) }, [])
  const id = useId()

  const join = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) { setErr(errorMessage('NAME_REQUIRED')); return }
    setBusy(true); setErr('')
    sfx().unlock()
    const res = await api(`/api/games/${code}/players`, returning ? { name, pin } : { name })
    setBusy(false)
    if (res.playerId) {
      sfx().join(); haptic('select')
      onJoined({ id: res.playerId, name: res.name, token: res.token, pin: res.pin })
    } else {
      setErr(errorMessage(res.error))
    }
  }

  const switchButton = (label: string, to: boolean) => (
    <button type="button" onClick={() => { setReturning(to); setErr('') }}
      className="w-full py-2 text-sm font-semibold text-purple-200 underline underline-offset-4 hover:text-white">
      {label}
    </button>
  )

  if (closed && !returning) {
    return (
      <Message icon={gs.phase === 'final' ? '🏁' : '🔒'} title={gs.phase === 'final' ? 'Hra sa už skončila' : 'Vstup je zavretý'}>
        <p className="text-white/80">
          {gs.phase === 'final'
            ? 'Ak bude odveta, vstup sa znova otvorí.'
            : 'Hra už beží. Popros moderátora, nech ťa ešte pustí. Táto stránka sa potom sama zmení.'}
        </p>
        {switchButton('Už hrám, chcem sa vrátiť', true)}
      </Message>
    )
  }

  return (
    <div className="hv-bg hv-particles flex items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-6 animate-fade-in">
        <div className="text-center space-y-2">
          <h1 className="text-3xl font-black text-white">{returning ? 'Vrátiť sa do hry' : 'Pripojiť sa'}</h1>
          <p className="text-white/85 text-sm">
            Kód hry <span className="font-mono font-bold text-white tracking-widest">{code}</span>
          </p>
        </div>
        <form onSubmit={join} className="hv-card-glow p-6 space-y-4">
          <div className="space-y-2">
            <label htmlFor={`${id}-name`} className="block text-sm font-semibold text-white/90">
              {returning ? 'Meno, pod ktorým hráš' : 'Tvoje meno alebo názov tímu'}
            </label>
            <input
              id={`${id}-name`}
              autoFocus
              autoComplete="off"
              enterKeyHint="go"
              value={name}
              onChange={e => { setName(e.target.value); setErr('') }}
              maxLength={LIMITS.nameLength}
              className="hv-input w-full px-4 py-3.5 text-lg"
            />
          </div>
          {returning ? (
            <div className="space-y-2">
              <label htmlFor={`${id}-pin`} className="block text-sm font-semibold text-white/90">Kód na návrat (povie ti ho moderátor)</label>
              <input
                id={`${id}-pin`}
                inputMode="numeric"
                autoComplete="off"
                value={pin}
                onChange={e => { setPin(e.target.value.replace(/\D/g, '').slice(0, 6)); setErr('') }}
                className="hv-input w-full px-4 py-3.5 text-center font-mono text-2xl tracking-[0.3em]"
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-white/70">Nemáš nápad?</span>
              {nicks.map(nk => (
                <button key={nk} type="button" onClick={() => { setName(nk); setErr('') }}
                  className="rounded-full border border-white/25 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition">
                  {nk}
                </button>
              ))}
            </div>
          )}
          <ErrorNote>{err}</ErrorNote>
          <button
            type="submit"
            disabled={busy || !name.trim() || (returning && pin.length !== 6)}
            className="hv-btn-primary w-full py-3.5 text-lg"
          >
            {busy ? 'Pripájam…' : returning ? 'Vrátiť sa →' : 'Pripojiť sa →'}
          </button>
          {returning ? switchButton('Som tu nový', false) : switchButton('Už hrám, chcem sa vrátiť', true)}
        </form>
      </div>
    </div>
  )
}

// ─── Player Lobby ─────────────────────────────────────────────────────────────

function PlayerLobby({ gs, session }: { gs: GameState; session: PlayerSession }) {
  const prevCount = useRef(gs.playerCount)
  useEffect(() => {
    if (gs.playerCount > prevCount.current) sfx().join()
    prevCount.current = gs.playerCount
  }, [gs.playerCount])
  return (
    <div className="hv-bg hv-particles flex flex-col items-center justify-center p-6 gap-6">
      <div role="status" className="text-center animate-fade-in space-y-2">
        <div aria-hidden className="text-5xl">👋</div>
        <h1 className="text-2xl font-black text-white">Si v hre!</h1>
        <p className="text-white/85">
          {gs.phase === 'lobby' ? 'Čakáme na ostatných. Hru spustí moderátor.' : 'Moderátor práve nastavuje kolá. O chvíľu začíname.'}
        </p>
      </div>
      <div className="hv-card-glow p-6 w-full max-w-sm text-center">
        <p className="hv-text-dim text-xs uppercase tracking-widest mb-1">Hráš ako</p>
        <p className="text-2xl font-black text-white break-words">{session.name}</p>
        <p className="mt-3 text-xs text-white/75">
          Kód na návrat z iného telefónu: <span className="font-mono text-sm font-bold tracking-widest text-white">{session.pin}</span>
        </p>
      </div>
      <div className="hv-card p-5 w-full max-w-sm">
        <h2 className="text-xs hv-text-dim uppercase tracking-widest font-semibold mb-3">V hre: {players(gs.playerCount)}</h2>
        <PlayerList players={gs.players} />
      </div>
    </div>
  )
}

// ─── Answer distribution bars (shown after a round locks) ─────────────────────

function AnswerDistribution({ stats, correct, mine }: {
  stats: Record<string, number>
  correct: string | null
  mine: string | null
}) {
  const total = Object.values(stats).reduce((a, b) => a + b, 0)
  return (
    <div className="hv-card px-4 py-4">
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-widest text-white/75">Ako odpovedali všetci</h2>
      <ul className="flex items-end gap-2 md:gap-3">
        {ANSWER_LABELS.map((letter, i) => {
          const n = stats[letter] ?? 0
          const pct = total ? Math.round((n / total) * 100) : 0
          const isCorrect = correct === letter
          return (
            <li key={letter} className="flex flex-1 flex-col items-center gap-1">
              <span className="text-sm font-bold text-white">{n}</span>
              <span aria-hidden className="flex h-20 w-full items-end rounded-lg bg-white/10">
                <span
                  className={`w-full rounded-lg transition-all duration-700 ${isCorrect ? 'bg-green-400' : 'bg-white/40'}`}
                  style={{ height: `${Math.max(pct, n > 0 ? 8 : 0)}%` }}
                />
              </span>
              <span className={`text-sm font-black ${isCorrect ? 'text-green-300' : 'text-white/80'}`}>
                <span aria-hidden>{ANSWER_ICONS[i]}</span> {letter}
              </span>
              <span className="h-4 text-xs font-bold text-purple-200">{mine === letter ? 'ty' : ''}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// ─── Player Game (question + answer phase) ────────────────────────────────────

function PlayerGame({ gs, code, session, deltas, onRefresh }: {
  gs: GameState; code: string; session: PlayerSession; deltas?: Record<string, number>; onRefresh: () => void
}) {
  const round = gs.round
  const q = gs.question
  const running = round?.status === 'running'
  const remaining = useRemaining(running ? round.timer_deadline : null)
  const [err, setErr] = useState('')

  // Voľba platí len pre túto otázku, preto sa nikdy neprenesie do ďalšej.
  const qKey = round ? `${round.id}:${round.q_index}` : ''
  const [pick, setPick] = useState<{ key: string; letter: string; sent: boolean } | null>(null)
  const mine = pick?.key === qKey ? pick : null
  const myAnswer = mine?.letter ?? gs.myAnswer ?? null
  useEffect(() => { setErr('') }, [qKey])

  if (!round || !q) {
    return <PlayerWaiting message="Čakáme na ďalšiu otázku…" gs={gs} />
  }

  const locked = ['locked', 'results', 'finished'].includes(round.status)
  const timeUp = running && remaining === 0

  const submitAnswer = async (letter: string) => {
    if (myAnswer || !running || timeUp) return
    setErr('')
    setPick({ key: qKey, letter, sent: false })
    sfx().select(); haptic('select')
    const send = () => api(`/api/games/${code}/answers`, {
      playerId: session.id, token: session.token, roundId: round.id, qIndex: round.q_index, answer: letter,
    })
    let res = await send()
    // Krátky výpadok wifi nesmie hráča obrať o odpoveď. Server počíta len prvú, takže opakovanie je bezpečné.
    for (let i = 0; i < 2 && (res.error === 'NETWORK' || res.error === 'SERVER'); i++) {
      await new Promise(r => setTimeout(r, 700))
      res = await send()
    }
    if (res.error) {
      setPick(p => (p?.key === qKey ? null : p))
      setErr(errorMessage(res.error))
      onRefresh()
    } else {
      setPick(p => (p?.key === qKey ? { key: qKey, letter: res.answer ?? letter, sent: true } : p))
    }
  }

  const options = [q.a, q.b, q.c, q.d]
  const status =
    round.status === 'shown' ? 'Moderátor číta otázku. Odpovede sa odomknú o chvíľu.'
      : timeUp && !myAnswer ? 'Čas vypršal. Čakáme na výsledok.'
        : running && myAnswer ? (mine && !mine.sent ? 'Posielam odpoveď…' : 'Odpoveď je zapísaná. Čakáme na ostatných.')
          : ''

  return (
    <div className="hv-stage flex flex-col px-4 pb-20 pt-3 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm md:text-base font-semibold text-white">
        <span>Kolo {round.idx + 1}/{gs.total_rounds} · Otázka {q.qIndex + 1}/{q.total}</span>
        <div className="flex items-center gap-2">
          <StreakBadge count={gs.myStats?.streak ?? 0} />
          {gs.myPlayer && <span className="rounded-full bg-black/40 px-3 py-1">{gs.myPlayer.score} b</span>}
        </div>
      </div>

      <div className="mx-auto w-full max-w-4xl flex-1 py-3 flex flex-col gap-4">
        {running && remaining !== null && (
          <div className="flex items-center justify-center gap-4">
            <TimerRing remaining={remaining} seconds={round.question_seconds} />
            <span className="text-sm font-semibold text-white">{gs.answeredCount ?? 0} z {gs.playerCount}<br />už odpovedalo</span>
          </div>
        )}

        <div className="hv-card px-5 py-6 md:px-8 md:py-10">
          <h1 className="font-sans tracking-normal text-white text-xl md:text-3xl font-black leading-snug text-center break-words">{q.text}</h1>
        </div>

        <div role="status" className={status ? 'hv-card px-4 py-3 text-center text-sm md:text-base font-bold text-white' : 'sr-only'}>{status}</div>
        <ErrorNote>{err}</ErrorNote>

        {locked && q.correct && (
          <div role="status" className="hv-card p-4 text-center">
            {myAnswer === q.correct
              ? <p className="text-green-300 font-black text-xl">✓ Správne!</p>
              : myAnswer
                ? <p className="text-red-300 font-black text-xl">✗ Tentoraz nie</p>
                : <p className="text-white font-black text-xl">Bez odpovede</p>}
            <p className="text-white/85 mt-1 text-sm">
              Správna odpoveď: <span className="font-bold text-white">{q.correct} – {options[ANSWER_LABELS.indexOf(q.correct)]}</span>
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
          {ANSWER_LABELS.map((letter, i) => options[i] ? (
            <AnswerBtn
              key={`${qKey}${letter}`}
              letter={letter}
              text={options[i]}
              index={i}
              selected={myAnswer === letter}
              correct={locked ? q.correct : null}
              locked={!running || !!myAnswer || timeUp}
              onClick={() => submitAnswer(letter)}
            />
          ) : null)}
        </div>

        {locked && gs.answerStats && (
          <AnswerDistribution stats={gs.answerStats} correct={q.correct ?? null} mine={myAnswer} />
        )}

        {round.status === 'results' && (
          <div className="hv-card p-4">
            <h2 className="text-white/75 text-xs uppercase tracking-widest font-semibold mb-4">Priebežné poradie</h2>
            <GameLeaderboard players={gs.players} highlight={session.id} deltas={deltas} />
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Player Final ─────────────────────────────────────────────────────────────

function PlayerFinal({ gs, playerId, reduced }: { gs: GameState; playerId: string; reduced?: boolean }) {
  const me = gs.players.find(p => p.id === playerId)
  const won = me?.rank === 1 && me.score > 0
  const stats: PlayerStats | null = gs.myStats
  const [shared, setShared] = useState(false)

  useEffect(() => {
    sfx().podium()
    if (won && !reduced) void bigConfetti()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const shareResult = async () => {
    if (!me) return
    const parts = [`${me.rank}. miesto z ${gs.players.length}`, pointsText(me.score)]
    if (stats?.total) parts.push(`${stats.correct}/${stats.total} správne`)
    if (stats && stats.best >= 2) parts.push(`séria ${stats.best} 🔥`)
    const text = `Herd Vote: ${parts.join(' · ')}`
    try {
      if (navigator.share) await navigator.share({ text })
      else {
        await navigator.clipboard.writeText(text)
        setShared(true)
        setTimeout(() => setShared(false), 2000)
      }
    } catch { /* zrušené zdieľanie */ }
  }

  return (
    <div className="hv-stage flex flex-col items-center justify-center px-4 pb-20 pt-6 gap-7">
      <div className="text-center animate-fade-in space-y-2">
        <div aria-hidden className="text-6xl">{won ? '👑' : '🏆'}</div>
        <h1 className="text-3xl font-black text-white">{won ? 'Víťazstvo je tvoje!' : 'Koniec hry!'}</h1>
        {me && <p className="text-white font-bold">{me.rank}. miesto · {pointsText(me.score)}</p>}
      </div>

      <FinalPodium players={gs.players} highlight={playerId} />

      {!!stats?.total && (
        <dl className="grid w-full max-w-md grid-cols-3 gap-2 text-center">
          {[
            ['Správne', `${stats.correct}/${stats.total}`],
            ['Zodpovedané', `${stats.answered}/${stats.total}`],
            ['Najdlhšia séria', String(stats.best)],
          ].map(([k, v]) => (
            <div key={k} className="hv-card flex flex-col-reverse px-2 py-3">
              <dt className="text-xs text-white/75">{k}</dt>
              <dd className="text-lg font-black text-white">{v}</dd>
            </div>
          ))}
        </dl>
      )}

      <button type="button" onClick={shareResult} className="hv-btn-secondary px-6 py-3 text-sm">
        {shared ? 'Skopírované ✓' : 'Zdieľať výsledok'}
      </button>
      <p className="text-center text-sm text-white/85">Nechaj stránku otvorenú. Ak moderátor spustí odvetu, si automaticky v hre.</p>
    </div>
  )
}

// ─── Skúšobná a plná hra ──────────────────────────────────────────────────────

/** Pred hrou povie moderátorovi, čo má zadarmo a čo ponúka plná verzia. */
function TrialNotice({ gs, lang }: { gs: GameState; lang: string }) {
  if (!gs.level || gs.level === 'full') return null
  const t = herdTexts(lang).game
  return (
    <div className="rounded-2xl border border-amber-300/60 bg-[hsl(250_30%_12%/0.92)] px-4 py-3 text-sm text-white">
      {gs.level === 'trial' ? <><p className="font-bold">{t.trialBadge}</p><p className="mt-0.5 text-white/90">{t.trialMore}</p></> : <p>{t.noneText}</p>}
      <a href={`/${lang}/herd-vote/upgrade`} className="mt-2 inline-block font-bold text-amber-200 underline underline-offset-4">{t.buy}</a>
    </div>
  )
}

// ─── Moderator Lobby ──────────────────────────────────────────────────────────

function ModeratorLobby({ gs, code, lang, onRefresh }: {
  gs: GameState; code: string; lang: string; onRefresh: () => Promise<void>
}) {
  const [locking, setLocking] = useState(false)
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState(false)
  const [canShare, setCanShare] = useState(false)
  const [bigQr, setBigQr] = useState(false)
  const joinUrl = `${window.location.origin}/${lang}/herd-vote/play/${code}`
  const shareText = `Pripoj sa do kvízu Herd Vote. Kód hry: ${code}`
  useEffect(() => { setCanShare(!!navigator.share) }, [])

  const lock = async () => {
    setLocking(true); setErr('')
    sfx().unlock(); sfx().lock()
    const res = await api(`/api/games/${code}/lock-lobby`)
    if (res.error) setErr(errorMessage(res.error))
    await onRefresh()
    setLocking(false)
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2200)
    } catch {
      setErr('Odkaz sa nepodarilo skopírovať. Označ ho a skopíruj ručne.')
    }
  }

  return (
    <div className="hv-bg hv-particles">
      <div className="max-w-2xl mx-auto p-4 pb-20 sm:p-6 sm:pb-20 space-y-5">
        <TrialNotice gs={gs} lang={lang} />
        <div className="hv-card-glow p-5 sm:p-8 text-center space-y-5">
          <div className="space-y-1">
            <h1 className="hv-text-dim text-xs uppercase tracking-widest font-semibold">Kód hry</h1>
            <div className="hv-code-hero text-5xl sm:text-7xl font-black text-white tracking-[0.12em] font-mono">{code}</div>
          </div>

          <button
            type="button"
            onClick={() => setBigQr(true)}
            aria-label="Zväčšiť QR kód na celú obrazovku"
            className="mx-auto block rounded-2xl bg-white p-2 shadow-lg transition hover:scale-[1.02]"
          >
            <Qr value={joinUrl} className="h-52 w-52 md:h-64 md:w-64" />
          </button>
          <button type="button" onClick={() => setBigQr(true)} className="px-3 py-2 text-sm font-semibold text-purple-200 underline underline-offset-4 hover:text-white">
            Zväčšiť na celú obrazovku
          </button>

          {bigQr && <BigQr code={code} url={joinUrl} onClose={() => setBigQr(false)} />}

          <div className="rounded-2xl border border-white/15 bg-white/10 p-4 space-y-3">
            <p className="flex items-center gap-2 text-sm font-bold text-white"><QrCode aria-hidden className="w-4 h-4" />Pozvi hráčov odkazom</p>
            <p className="select-all break-all rounded-xl bg-black/30 px-3 py-2 text-left font-mono text-xs text-white">{joinUrl}</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={copyLink} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-3 py-2.5 text-sm font-bold text-white hover:bg-white/20">
                {copied ? <Check aria-hidden className="w-4 h-4" /> : <Copy aria-hidden className="w-4 h-4" />}
                {copied ? 'Skopírované' : 'Kopírovať'}
              </button>
              {canShare ? (
                <button type="button" onClick={() => { navigator.share({ title: `Herd Vote ${code}`, text: shareText, url: joinUrl }).catch(() => {}) }}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-3 py-2.5 text-sm font-bold text-white hover:bg-white/20">
                  <Share2 aria-hidden className="w-4 h-4" />Zdieľať
                </button>
              ) : (
                <a href={`https://wa.me/?text=${encodeURIComponent(`${shareText}\n${joinUrl}`)}`} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-3 py-2.5 text-sm font-bold text-white hover:bg-white/20">
                  <Share2 aria-hidden className="w-4 h-4" />WhatsApp
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="hv-card p-5">
          <h2 role="status" className="mb-4 font-bold text-white">V hre: {players(gs.playerCount)}</h2>
          {gs.players.length === 0
            ? <p className="text-white/80 text-sm">Zatiaľ nikto. Hráči naskenujú QR kód alebo zadajú kód hry na deeptalks.eu.</p>
            : <PlayerList players={gs.players} />}
        </div>

        <ErrorNote>{err}</ErrorNote>
        <button type="button" onClick={lock} disabled={locking || gs.players.length === 0} className="hv-btn-primary w-full py-4 text-lg">
          {locking ? 'Pokračujem…' : gs.players.length === 0 ? 'Čakáme na prvého hráča' : 'Všetci sú tu, vybrať kategórie →'}
        </button>
      </div>
    </div>
  )
}

function BigQr({ code, url, onClose }: { code: string; url: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div role="dialog" aria-modal="true" aria-label="Pripojenie do hry" onClick={onClose}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-5 bg-[hsl(250_40%_6%)] p-4">
      <p className="font-mono text-5xl font-black tracking-[0.12em] text-white md:text-8xl">{code}</p>
      <div className="rounded-3xl bg-white p-4"><Qr value={url} className="h-[min(80vw,58vh)] w-[min(80vw,58vh)]" /></div>
      <p className="break-all text-center text-white">{url.replace(/^https?:\/\//, '')}</p>
      <button ref={closeRef} type="button" onClick={onClose} className="hv-btn-secondary px-6 py-2.5">Zavrieť</button>
    </div>
  )
}

// ─── Moderator Round Setup ────────────────────────────────────────────────────

const GROUP_FILTERS = [
  { key: 'all', label: 'Všetky' },
  { key: 'zabava', label: '🎬 Zábava' },
  { key: 'sport', label: '⚽ Šport' },
  { key: 'historia', label: '⚔️ História' },
  { key: 'geo', label: '🌍 Geografia' },
  { key: 'veda', label: '🔬 Veda' },
  { key: 'jedlo', label: '🍕 Jedlo' },
  { key: 'kultura', label: '🎨 Kultúra' },
  { key: 'tech', label: '💻 Technológie' },
  { key: 'sk', label: '🇸🇰 Slovensko' },
  { key: 'funny', label: '🤯 Kuriozity' },
  { key: 'deti', label: '🧒 Pre deti' },
  { key: 'deeptalks', label: '💬 DeepTalks' },
]

const searchable = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function ModeratorRoundSetup({ gs, code, lang, onRefresh }: {
  gs: GameState; code: string; lang: string; onRefresh: () => Promise<void>
}) {
  const configured = gs.rounds ?? []
  const max = sizeLimits(gs.level ?? 'full')
  const totalRounds = gs.total_rounds || 0
  const nextIdx = configured.length

  const [categories, setCategories] = useState<Category[] | null>(null)
  const [catErr, setCatErr] = useState(false)

  // Krok 1: výber kategórií
  const [selCats, setSelCats] = useState<Category[]>([])
  const [search, setSearch] = useState('')
  const [filterGroup, setFilterGroup] = useState('all')
  // null = toľko kôl, koľko kategórií
  const [numRounds, setNumRounds] = useState<number | null>(null)
  const roundsCount = Math.min(max.rounds, Math.max(1, numRounds ?? selCats.length))

  // Krok 2: nastavenie kôl. Výber kategórií prežije aj obnovenie stránky.
  const picksKey = `herd-picks-${code}`
  const [pickedCats, setPickedCats] = useState<Category[]>(() => memory.get<Category[]>(picksKey) ?? [])
  const [catId, setCatId] = useState('')
  const [qCount, setQCount] = useState(5)
  const [seconds, setSeconds] = useState(30)
  const [scoringMode, setScoringMode] = useState<'classic' | 'podium'>('classic')
  const [classic, setClassic] = useState({ correct: 1, speedBonus: 2, incorrect: 0, none: 0 })
  const [podium, setPodium] = useState({ t1: 5, t2: 3, t3: 1, incorrect: 0, none: 0 })

  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const loadCategories = useCallback(async () => {
    setCatErr(false)
    try {
      const r = await fetch('/api/herd-vote/categories')
      const d = await r.json()
      if (!r.ok || !Array.isArray(d.categories)) throw new Error()
      setCategories(d.categories)
      setCatId(prev => prev || d.categories[0]?.id || '')
    } catch { setCatErr(true) }
  }, [])
  useEffect(() => { void loadCategories() }, [loadCategories])

  const toggleCat = (cat: Category) =>
    setSelCats(prev => prev.some(c => c.id === cat.id)
      ? prev.filter(c => c.id !== cat.id)
      : max.rounds === 1 ? [cat]
        : prev.length < max.rounds ? [...prev, cat] : prev)

  const run = async (work: () => Promise<{ error?: string }>) => {
    setBusy(true); setErr('')
    const res = await work()
    if (res.error) setErr(errorMessage(res.error))
    await onRefresh()
    setBusy(false)
  }

  const confirmCategories = () => run(async () => {
    const res = await api(`/api/games/${code}/config`, { totalRounds: roundsCount })
    if (!res.error) { setPickedCats(selCats); memory.set(picksKey, selCats) }
    return res
  })

  const backToCategories = () => run(async () => {
    const res = await api(`/api/games/${code}/config`, { reset: true })
    if (!res.error) { setSelCats(pickedCats); setPickedCats([]); memory.set(picksKey, null) }
    return res
  })

  const presetCat = pickedCats[nextIdx] as Category | undefined
  const chosenCat = presetCat ?? categories?.find(c => c.id === catId)
  const restPreset = pickedCats.length >= totalRounds && totalRounds - nextIdx > 1

  const saveRounds = (last: number) => run(async () => {
    const scoring = scoringMode === 'classic'
      ? { mode: 'classic', ...classic }
      : { mode: 'podium', tiers: [podium.t1, podium.t2, podium.t3], incorrect: podium.incorrect, none: podium.none }
    for (let index = nextIdx; index <= last; index++) {
      const categoryId = pickedCats[index]?.id ?? catId
      const res = await api(`/api/games/${code}/rounds/config`, { index, categoryId, questions: qCount, questionSeconds: seconds, scoring })
      if (res.error) return res
    }
    return {}
  })

  const startGame = () => run(async () => {
    const res = await api(`/api/games/${code}/rounds/start`, { index: 0 })
    if (!res.error) memory.set(picksKey, null)
    return res
  })

  // ── KROK 1 ────────────────────────────────────────────────────────────────
  if (gs.phase === 'config') {
    const filtered = (categories ?? []).filter(c =>
      searchable(c.name).includes(searchable(search.trim())) && (filterGroup === 'all' || c.group_tag === filterGroup))
    const groups = GROUP_FILTERS.filter(g => g.key === 'all' || categories?.some(c => c.group_tag === g.key))

    return (
      <div className="hv-bg hv-particles">
        <div className="max-w-2xl mx-auto p-4 pb-20 sm:p-6 sm:pb-20 space-y-4">
          <div className="pt-2">
            <h1 className="text-2xl font-black text-white">{max.rounds === 1 ? 'Vyber kategóriu' : 'Vyber kategórie'}</h1>
            <p className="text-white/85 text-sm">{max.rounds > 1 && 'Každá kategória je jedno kolo, v poradí, v akom ich vyberieš. '}V hre: {players(gs.playerCount)}.</p>
          </div>

          <TrialNotice gs={gs} lang={lang} />

          <input
            type="search"
            aria-label="Hľadať kategóriu"
            value={search}
            onChange={e => { setSearch(e.target.value); if (e.target.value) setFilterGroup('all') }}
            placeholder="Hľadaj kategóriu…"
            className="hv-input w-full px-4 py-3 text-base"
          />

          {groups.length > 2 && (
            <div className="flex flex-wrap gap-2">
              {groups.map(g => (
                <button
                  key={g.key}
                  type="button"
                  aria-pressed={filterGroup === g.key}
                  onClick={() => { setFilterGroup(g.key); setSearch('') }}
                  className={`px-3 py-2 rounded-full text-xs font-semibold border transition ${
                    filterGroup === g.key ? 'border-white bg-white text-purple-900' : 'border-white/25 bg-black/30 text-white hover:bg-black/50'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          )}

          {catErr ? (
            <div className="hv-card p-6 text-center space-y-3">
              <p role="alert" className="font-semibold text-white">Kategórie sa nepodarilo načítať.</p>
              <button type="button" onClick={loadCategories} className="hv-btn-secondary px-5 py-2.5">Skúsiť znova</button>
            </div>
          ) : !categories ? (
            <div role="status" className="hv-card p-6 text-center text-white/80">Načítavam kategórie…</div>
          ) : (
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5">
              {filtered.length === 0 && (
                <div className="hv-card col-span-full p-6 text-center text-white/80">
                  {categories.length ? 'Takú kategóriu nemáme. Skús iné slovo.' : 'Zatiaľ nie je pripravená žiadna kategória s otázkami.'}
                </div>
              )}
              {filtered.map(cat => {
                const selIdx = selCats.findIndex(c => c.id === cat.id)
                const isSel = selIdx >= 0
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={isSel}
                    onClick={() => toggleCat(cat)}
                    className={`text-left p-4 rounded-2xl border-2 transition relative ${
                      isSel ? 'border-white bg-purple-900/90' : 'border-white/15 bg-[hsl(250_20%_14%/0.8)] hover:border-white/50'
                    }`}
                  >
                    {isSel && (
                      <span className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-white flex items-center justify-center text-purple-900 text-sm font-black">
                        <span className="sr-only">Kolo </span>{selIdx + 1}
                      </span>
                    )}
                    <div aria-hidden className="text-xl mb-1">{cat.icon ?? '❓'}</div>
                    <div className="font-semibold text-sm leading-snug pr-7 text-white">{cat.name}</div>
                    {cat.description_sk && <div className="text-xs mt-0.5 hv-text-dim leading-snug line-clamp-2">{cat.description_sk}</div>}
                    <div className="text-xs mt-1.5 text-purple-200 font-semibold">{plural(cat.question_count, 'otázka', 'otázky', 'otázok')}</div>
                  </button>
                )
              })}
            </div>
          )}

          <div className="sticky bottom-3 z-10 space-y-3 rounded-2xl border border-white/20 bg-[hsl(250_30%_10%/0.96)] p-4 shadow-2xl">
            {selCats.length > 0 && max.rounds > 1 && (
              <div className="flex items-center gap-3 pr-12 sm:pr-0">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-white">Počet kôl</div>
                  <div className="text-xs hv-text-dim">
                    {roundsCount > selCats.length
                      ? `Pre ${roundsText(roundsCount - selCats.length)} navyše vyberieš kategóriu v ďalšom kroku.`
                      : roundsCount < selCats.length
                        ? 'Použijú sa len prvé vybrané kategórie.'
                        : 'Jedno kolo na každú kategóriu.'}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button type="button" aria-label="Ubrať kolo" disabled={roundsCount <= 1} onClick={() => setNumRounds(roundsCount - 1)}
                    className="w-11 h-11 rounded-lg border border-white/25 text-lg text-white hover:bg-white/10 disabled:opacity-40">−</button>
                  <span aria-live="polite" className="w-6 text-center text-lg font-black text-white">{roundsCount}</span>
                  <button type="button" aria-label="Pridať kolo" disabled={roundsCount >= max.rounds} onClick={() => setNumRounds(roundsCount + 1)}
                    className="w-11 h-11 rounded-lg border border-white/25 text-lg text-white hover:bg-white/10 disabled:opacity-40">+</button>
                </div>
              </div>
            )}
            <ErrorNote>{err}</ErrorNote>
            <button type="button" onClick={confirmCategories} disabled={selCats.length === 0 || busy} className="hv-btn-primary w-full py-3.5 text-base">
              {busy ? 'Ukladám…' : selCats.length === 0 ? 'Vyber aspoň jednu kategóriu' : `Pokračovať: ${roundsText(roundsCount)} →`}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ── KROK 2 ────────────────────────────────────────────────────────────────
  const allConfigured = totalRounds > 0 && configured.length >= totalRounds
  const setC = (key: keyof typeof classic) => (n: number) => setClassic(c => ({ ...c, [key]: n }))
  const setP = (key: keyof typeof podium) => (n: number) => setPodium(p => ({ ...p, [key]: n }))

  return (
    <div className="hv-bg hv-particles">
      <div className="max-w-2xl mx-auto p-4 pb-20 sm:p-6 sm:pb-20 space-y-5">
        <div className="pt-2">
          <h1 className="text-2xl font-black text-white">{allConfigured ? 'Všetko je pripravené' : 'Nastavenie kôl'}</h1>
          <p className="text-white/85 text-sm">Hra {code} · {players(gs.playerCount)} · {roundsText(totalRounds)}</p>
        </div>

        <TrialNotice gs={gs} lang={lang} />

        <ol className="grid grid-cols-3 gap-2">
          {Array.from({ length: totalRounds }, (_, i) => {
            const done = i < configured.length
            return (
              <li key={i} aria-current={i === nextIdx ? 'step' : undefined}
                className={`min-w-0 rounded-xl border-2 bg-[hsl(250_20%_14%/0.8)] p-2.5 text-center ${done ? 'border-green-400' : i === nextIdx ? 'border-white' : 'border-white/10'}`}>
                <div className="text-sm font-bold text-white">{done ? '✓ ' : ''}Kolo {i + 1}</div>
                {pickedCats[i] && <div className="text-xs hv-text-dim truncate">{pickedCats[i].name}</div>}
                {done && <div className="text-xs hv-text-dim">{plural(configured[i].count, 'otázka', 'otázky', 'otázok')}</div>}
              </li>
            )
          })}
        </ol>

        {!allConfigured && (
          <div className="hv-card-glow p-5 sm:p-6 space-y-5">
            <h2 className="font-bold text-white text-lg">Kolo {nextIdx + 1}{presetCat ? `: ${presetCat.name}` : ''}</h2>

            {!presetCat && (
              <div className="space-y-2">
                <label htmlFor="hv-cat" className="block text-xs hv-text-dim uppercase tracking-widest font-semibold">Kategória</label>
                <select id="hv-cat" value={catId} onChange={e => setCatId(e.target.value)} className="hv-input w-full px-3 py-2.5 text-base">
                  {(categories ?? []).map(c => <option key={c.id} value={c.id}>{c.name} ({c.question_count})</option>)}
                </select>
                {catErr && <button type="button" onClick={loadCategories} className="text-sm text-purple-200 underline">Načítať kategórie znova</button>}
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <NumberField label="Počet otázok" min={1} max={max.questions} value={qCount} onChange={setQCount} />
              <NumberField label="Sekúnd na otázku" min={LIMITS.minSeconds} max={LIMITS.maxSeconds} value={seconds} onChange={setSeconds} />
            </div>
            {chosenCat && qCount > chosenCat.question_count && (
              <p className="text-sm text-amber-200">Táto kategória má {plural(chosenCat.question_count, 'otázku', 'otázky', 'otázok')}, kolo bude kratšie.</p>
            )}

            <fieldset className="space-y-3">
              <legend className="text-xs hv-text-dim uppercase tracking-widest font-semibold mb-2">Bodovanie</legend>
              <div className="grid grid-cols-2 gap-2">
                {([['classic', '🎯 Klasické', 'body za správnu odpoveď a rýchlosť'], ['podium', '🏎 Poradové', 'najviac dostane najrýchlejší']] as const).map(([mode, title, desc]) => (
                  <button key={mode} type="button" aria-pressed={scoringMode === mode} onClick={() => setScoringMode(mode)}
                    className={`p-3 rounded-xl border-2 text-left transition ${scoringMode === mode ? 'border-white bg-purple-900/80' : 'border-white/20 hover:border-white/50'}`}>
                    <span className="block font-bold text-sm text-white">{title}</span>
                    <span className="block text-xs mt-0.5 text-white/75">{desc}</span>
                  </button>
                ))}
              </div>
              <details className="rounded-xl border border-white/15 p-4">
                <summary className="cursor-pointer text-sm font-semibold text-white">Upraviť body</summary>
                <div className="mt-4 space-y-3">
                  {scoringMode === 'classic' ? (
                    <>
                      <NumberField key="cc" compact label="Správna odpoveď" min={0} max={LIMITS.points} value={classic.correct} onChange={setC('correct')} />
                      <NumberField key="cs" compact label="Bonus za rýchlosť" hint="Najviac navyše za bleskovú odpoveď, 0 = vypnuté" min={0} max={LIMITS.points} value={classic.speedBonus} onChange={setC('speedBonus')} />
                      <NumberField key="ci" compact label="Zlá odpoveď" min={-LIMITS.points} max={LIMITS.points} value={classic.incorrect} onChange={setC('incorrect')} />
                      <NumberField key="cn" compact label="Žiadna odpoveď" min={-LIMITS.points} max={LIMITS.points} value={classic.none} onChange={setC('none')} />
                      <p className="text-xs hv-text-dim">Za sériu správnych odpovedí pribudne automaticky 1 až 5 bodov.</p>
                    </>
                  ) : (
                    <>
                      <NumberField key="p1" compact label="Prvá správna odpoveď" min={0} max={LIMITS.points} value={podium.t1} onChange={setP('t1')} />
                      <NumberField key="p2" compact label="Druhá správna odpoveď" min={0} max={LIMITS.points} value={podium.t2} onChange={setP('t2')} />
                      <NumberField key="p3" compact label="Každá ďalšia správna" min={0} max={LIMITS.points} value={podium.t3} onChange={setP('t3')} />
                      <NumberField key="pi" compact label="Zlá odpoveď" min={-LIMITS.points} max={LIMITS.points} value={podium.incorrect} onChange={setP('incorrect')} />
                      <NumberField key="pn" compact label="Žiadna odpoveď" min={-LIMITS.points} max={LIMITS.points} value={podium.none} onChange={setP('none')} />
                    </>
                  )}
                </div>
              </details>
            </fieldset>

            <ErrorNote>{err}</ErrorNote>
            {restPreset && (
              <button type="button" onClick={() => saveRounds(totalRounds - 1)} disabled={busy} className="hv-btn-primary w-full py-3.5 text-base">
                {busy ? 'Ukladám…' : 'Použiť pre všetky zvyšné kolá'}
              </button>
            )}
            <button type="button" onClick={() => saveRounds(nextIdx)} disabled={busy || (!presetCat && !catId)}
              className={`${restPreset ? 'hv-btn-secondary' : 'hv-btn-primary'} w-full py-3.5 text-base`}>
              {busy ? 'Ukladám…' : nextIdx < totalRounds - 1 ? `Uložiť len kolo ${nextIdx + 1}` : 'Uložiť kolo ✓'}
            </button>
          </div>
        )}

        {allConfigured && (
          <div className="hv-card p-6 space-y-4 text-center">
            <p className="text-white">Skontroluj, či majú všetci otvorený telefón, a môžeme začať.</p>
            <ErrorNote>{err}</ErrorNote>
            <button type="button" onClick={startGame} disabled={busy} className="hv-btn-success w-full py-4 text-lg font-black">
              {busy ? 'Spúšťam…' : '🚀 Spustiť hru'}
            </button>
          </div>
        )}

        <button type="button" onClick={backToCategories} disabled={busy} className="w-full py-3 text-sm font-semibold text-white underline underline-offset-4">
          ← Zmeniť kategórie
        </button>
      </div>
    </div>
  )
}

// ─── Moderator Playing ────────────────────────────────────────────────────────

const STATUS_LABEL: Record<string, string> = {
  shown: 'Prečítaj otázku nahlas',
  running: 'Čas beží',
  locked: 'Odpovede sú uzamknuté',
  results: 'Výsledky otázky',
  finished: 'Kolo je na konci',
}

function ModeratorPlaying({ gs, code, onRefresh, deltas }: {
  gs: GameState; code: string; onRefresh: () => Promise<void>; deltas?: Record<string, number>
}) {
  const round = gs.round
  const q = gs.question
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const running = round?.status === 'running'
  const remaining = useRemaining(running ? round.timer_deadline : null)

  const act = useCallback(async (path: string, body?: unknown) => {
    setBusy(true); setErr('')
    sfx().unlock(); sfx().select()
    const res = await api(`/api/games/${code}/${path}`, body)
    if (res.error) setErr(errorMessage(res.error))
    await onRefresh()
    setBusy(false)
  }, [code, onRefresh])

  // Po vypršaní času sa odpovede uzamknú samé (server ich aj tak už neprijíma).
  const timeUp = running && remaining === 0
  const roundId = round?.id
  const qIndex = round?.q_index
  useEffect(() => {
    if (!timeUp || !roundId) return
    const id = setTimeout(() => { void act('rounds/lock', { roundId, qIndex }) }, 1200)
    return () => clearTimeout(id)
  }, [timeUp, roundId, qIndex, act])

  if (!round) return <div className="hv-bg"><Spinner /></div>

  const s = round.status
  const nextReadyRound = gs.rounds?.find(r => r.status === 'ready')
  const revealed = s === 'locked' || s === 'results'
  const stats = gs.answerStats ?? {}
  const maxStat = Math.max(1, ...Object.values(stats))
  const answered = gs.answeredCount ?? 0
  const everyone = gs.playerCount > 0 && answered >= gs.playerCount
  const minor = 'w-full flex-1 basis-28 md:basis-full rounded-xl border border-white/25 bg-black/20 px-1 py-2.5 text-sm font-semibold text-white transition hover:bg-black/40 disabled:opacity-50'

  return (
    <div className="hv-stage flex flex-col-reverse md:flex-row">
      {/* Ovládanie: na mobile prilepené dole, na počítači vľavo */}
      <div className="sticky bottom-0 z-20 md:static w-full md:w-72 shrink-0 bg-[hsl(250_30%_12%/0.96)] md:bg-black/40 border-t md:border-t-0 md:border-r border-white/20 p-4 md:p-5 flex flex-col gap-3">
        <div className="flex md:flex-col items-center justify-between gap-3">
          <p role="status" className="font-bold text-white md:text-center">{timeUp ? 'Čas vypršal' : STATUS_LABEL[s]}</p>
          {running && remaining !== null && <TimerRing remaining={remaining} seconds={round.question_seconds} />}
          {(running || revealed) && (
            <p className="text-center text-sm text-white"><span className="text-2xl md:text-3xl font-black">{answered}/{gs.playerCount}</span> odpovedalo</p>
          )}
        </div>

        <ErrorNote>{err}</ErrorNote>

        <div className="flex flex-wrap gap-2.5 pr-12 md:pr-0">
          {s === 'shown' && (
            <button type="button" onClick={() => act('rounds/timer/start', { roundId: round.id })} disabled={busy} className="hv-btn-success w-full py-3">
              ▶ Spustiť čas ({round.question_seconds} s)
            </button>
          )}
          {running && (
            <>
              <button type="button" onClick={() => act('rounds/lock', { roundId: round.id, qIndex: round.q_index })} disabled={busy}
                className={`${everyone ? 'hv-btn-success' : 'hv-btn-warning'} w-full py-3`}>
                {everyone ? 'Všetci odpovedali, uzamknúť ✓' : '🔒 Uzamknúť odpovede'}
              </button>
              <button type="button" onClick={() => act('rounds/timer/extend', { seconds: 10, roundId: round.id })} disabled={busy} className={minor}>
                Pridať 10 sekúnd
              </button>
            </>
          )}
          {s === 'locked' && (
            <button type="button" onClick={() => act('rounds/results', { roundId: round.id })} disabled={busy} className="hv-btn-primary w-full py-3">
              Pripísať body a ukázať poradie
            </button>
          )}
          {s === 'results' && (
            <button type="button" onClick={() => act('rounds/next', { roundId: round.id })} disabled={busy} className="hv-btn-primary w-full py-3">
              {q && q.qIndex < q.total - 1 ? 'Ďalšia otázka →' : nextReadyRound ? 'Ukončiť kolo ✓' : 'Ukončiť hru a vyhlásiť víťaza 🏆'}
            </button>
          )}
          {s === 'finished' && (nextReadyRound ? (
            <button type="button" onClick={() => act('rounds/start', { index: nextReadyRound.idx })} disabled={busy} className="hv-btn-success w-full py-3">
              ▶ Spustiť kolo {nextReadyRound.idx + 1}
            </button>
          ) : (
            <button type="button" onClick={() => act('end')} disabled={busy} className="hv-btn-primary w-full py-3">Vyhlásiť víťaza 🏆</button>
          ))}
          {(s === 'shown' || running || s === 'locked') && (
            <button type="button" disabled={busy} className={minor}
              onClick={() => { if (confirm('Preskočiť túto otázku? Nikto za ňu nedostane body.')) void act('rounds/skip', { roundId: round.id }) }}>
              Preskočiť otázku
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 min-w-0 p-4 md:p-6 space-y-4">
        <div className="flex items-center justify-between text-sm md:text-base font-semibold text-white">
          <span>Kolo {round.idx + 1}/{gs.total_rounds}</span>
          {q && s !== 'finished' && <span>Otázka {q.qIndex + 1}/{q.total}</span>}
        </div>

        {s === 'finished' ? (
          <div className="hv-card p-5">
            <h1 className="mb-4 text-xl font-black text-white">Poradie po {round.idx + 1}. kole</h1>
            <GameLeaderboard players={gs.players} />
          </div>
        ) : q && (
          <>
            <div className="hv-card px-5 py-6 md:px-8 md:py-10">
              <h1 className="font-sans tracking-normal text-white text-xl md:text-4xl font-black leading-snug text-center break-words">{q.text}</h1>
            </div>

            <ul className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
              {ANSWER_LABELS.map((letter, i) => {
                const text = [q.a, q.b, q.c, q.d][i]
                if (!text) return null
                const cnt = stats[letter] ?? 0
                const isCorrect = q.correct === letter
                return (
                  <li key={letter} className={`${ANSWER_COLORS[i]} rounded-2xl p-4 md:p-5 shadow-lg transition-opacity ${isCorrect ? 'ring-4 ring-white' : revealed ? 'opacity-60' : ''}`}>
                    <div className="flex items-center gap-3">
                      <span aria-hidden className="w-8 text-center text-2xl text-white/80 shrink-0">{ANSWER_ICONS[i]}</span>
                      <span className="font-black flex-1 min-w-0 break-words text-white text-lg md:text-2xl leading-snug"><span className="sr-only">{letter}: </span>{text}</span>
                      {isCorrect && <span role="img" aria-label="Správna odpoveď" className="text-2xl text-white">✓</span>}
                      {revealed && <span className="font-black text-white text-lg tabular-nums">{cnt}×</span>}
                    </div>
                    {revealed && (
                      <div aria-hidden className="mt-2 h-2 bg-black/25 rounded-full overflow-hidden">
                        <motion.div className="h-full rounded-full bg-white"
                          initial={{ width: 0 }} animate={{ width: `${Math.round((cnt / maxStat) * 100)}%` }}
                          transition={{ duration: 0.7, ease: 'easeOut' }} />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>

            {revealed && <FunFactCard text={q.funFact} />}

            {s === 'results' && (
              <div className="hv-card p-5">
                <h2 className="text-white/75 text-xs uppercase tracking-widest font-semibold mb-4">Priebežné poradie</h2>
                <GameLeaderboard players={gs.players} deltas={deltas} />
              </div>
            )}
          </>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <ReturnCodes players={gs.players} />
          <details className="hv-card p-4 text-sm text-white">
            <summary className="cursor-pointer font-semibold">Oneskorenci a koniec hry</summary>
            <div className="mt-3 space-y-2">
              <button type="button" onClick={() => act('lock-lobby', { locked: !gs.lobby_locked })} disabled={busy} className={minor}>
                {gs.lobby_locked ? 'Otvoriť vstup pre nových hráčov' : 'Zavrieť vstup do hry'}
              </button>
              <button type="button" disabled={busy} className={minor}
                onClick={() => { if (confirm('Naozaj ukončiť celú hru a ukázať konečné poradie?')) void act('end') }}>
                Ukončiť hru predčasne
              </button>
            </div>
          </details>
        </div>
      </div>
    </div>
  )
}

// ─── Moderator Final ──────────────────────────────────────────────────────────

function ModeratorFinal({ gs, code, lang, reduced, onRefresh }: {
  gs: GameState; code: string; lang: string; reduced?: boolean; onRefresh: () => Promise<void>
}) {
  const list = gs.players
  const [revealed, setRevealed] = useState(list.length <= 2 ? list.length : 0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const allRevealed = revealed >= list.length

  const rematch = async () => {
    setBusy(true); setErr('')
    const res = await api(`/api/games/${code}/rematch`)
    if (res.error) setErr(errorMessage(res.error))
    await onRefresh()
    setBusy(false)
  }

  const reveal = () => { sfx().unlock(); sfx().reveal(); haptic('tick'); setRevealed(r => Math.min(r + 1, list.length)) }

  const firedRef = useRef(false)
  useEffect(() => {
    if (allRevealed && list.length && !firedRef.current) {
      firedRef.current = true
      sfx().podium()
      if (!reduced) void bigConfetti()
    }
  }, [allRevealed, list.length, reduced])

  return (
    <div className="hv-stage flex flex-col items-center justify-center px-4 pb-20 pt-6 gap-8">
      <div className="text-center animate-fade-in space-y-2">
        <div aria-hidden className="text-6xl">🏆</div>
        <h1 className="text-3xl md:text-4xl font-black text-white">{allRevealed ? 'Konečné poradie' : 'Kto vyhral?'}</h1>
        {!allRevealed && <p className="text-white">Odhaľuj výsledky od posledného miesta.</p>}
      </div>

      {allRevealed ? (
        <>
          <FinalPodium players={list} />
          <div className="w-full max-w-sm space-y-3">
            <ErrorNote>{err}</ErrorNote>
            {gs.level && gs.level !== 'full' ? (
              <div className="hv-card-glow space-y-3 p-5 text-center">
                <h2 className="font-sans text-lg font-bold tracking-normal text-white">{herdTexts(lang).game.doneTitle}</h2>
                <p className="text-sm text-white/90">{herdTexts(lang).game.doneText}</p>
                <a href={`/${lang}/herd-vote/upgrade`} className="hv-btn-primary block w-full py-4 text-lg font-black">{herdTexts(lang).game.buy}</a>
              </div>
            ) : (
              <button type="button" onClick={rematch} disabled={busy} className="hv-btn-success w-full py-4 text-lg font-black">
                {busy ? 'Pripravujem…' : '🔁 Odveta s tými istými hráčmi'}
              </button>
            )}
            <a href={`/${lang}/herd-vote/lobby`} className="hv-btn-secondary block w-full py-3 text-center">Späť na moje hry</a>
          </div>
        </>
      ) : (
        <div className="w-full max-w-md space-y-3">
          <button type="button" onClick={reveal} className="hv-btn-primary w-full py-4 text-lg">
            {list.length - revealed === 1 ? '🥇 Odhaliť víťaza!' : `Odhaliť ${list[list.length - 1 - revealed].rank}. miesto`}
          </button>
          <ol aria-live="polite" className="space-y-3">
            {list.slice(list.length - revealed).map((p, i) => (
              <li key={p.id} className="hv-card flex items-center gap-3 px-4 py-3 animate-reveal-up">
                <span className={`hv-lb-rank ${rankClass(p.rank)}`} style={{ width: '3rem', height: '3rem', fontSize: '1.25rem' }}>{p.rank}</span>
                <span aria-hidden className={`w-11 h-11 shrink-0 rounded-full ${AVATAR_COLORS[(list.length - revealed + i) % AVATAR_COLORS.length]} flex items-center justify-center text-white font-black`}>
                  {initials(p.name)}
                </span>
                <span className="flex-1 min-w-0 font-bold text-white text-xl truncate">{p.name}</span>
                <span className="font-black text-white text-xl tabular-nums whitespace-nowrap">{p.score} b</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}

// ─── Waiting screen for players between questions and rounds ──────────────────

function PlayerWaiting({ message, gs }: { message: string; gs: GameState }) {
  return (
    <div className="hv-bg hv-particles flex flex-col items-center justify-center p-6 gap-6">
      <div aria-hidden className="text-5xl">⏳</div>
      <p role="status" className="text-white text-lg font-semibold text-center">{message}</p>
      {gs.myPlayer && (
        <div className="hv-card-glow px-8 py-4 text-center">
          <p className="hv-text-dim text-xs uppercase tracking-widest">Tvoje skóre</p>
          <p className="text-3xl font-black text-white mt-1">{gs.myPlayer.score} b</p>
          <p className="text-sm text-white/85">{gs.myPlayer.rank}. miesto</p>
        </div>
      )}
    </div>
  )
}

// ─── Main orchestrator ────────────────────────────────────────────────────────

/** Počas hry nenechá zhasnúť displej; zhasnutý telefón by hráča odpojil. */
function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let done = false
    const acquire = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const next = await navigator.wakeLock.request('screen')
        if (done) void next.release()
        else lock = next
      } catch { /* slabá batéria alebo nepodporované */ }
    }
    void acquire()
    document.addEventListener('visibilitychange', acquire)
    return () => {
      done = true
      document.removeEventListener('visibilitychange', acquire)
      lock?.release().catch(() => {})
    }
  }, [active])
}

export default function GameScreen({ code, lang = 'sk' }: { code: string; lang?: string }) {
  const { gs, notFound, offline, loading, session, wasHost, join, refresh } = useGame(code)
  const reduced = !!useReducedMotion()

  // ── Zvuk, vibrácie, konfety, posuny v poradí ────────────────────────────────
  const [countdownTick, setCountdownTick] = useState(0)
  const [deltas, setDeltas] = useState<Record<string, number>>({})
  const board = useRef<Record<string, number>>({})
  const previous = useRef<{ status?: string; key?: string; phase?: string }>({})

  useEffect(() => {
    const unlock = () => sfx().unlock()
    window.addEventListener('pointerdown', unlock, { once: true })
    window.addEventListener('keydown', unlock, { once: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  const gsRef = useRef<GameState | null>(null)
  gsRef.current = gs
  const status = gs?.round?.status
  const key = gs?.round ? `${gs.round.id}:${gs.round.q_index}` : undefined
  const phase = gs?.phase
  useEffect(() => {
    const g = gsRef.current
    if (!g) return
    const before = previous.current
    previous.current = { status, key, phase }
    if (phase === 'lobby') board.current = {}

    // Prvé načítanie (aj po obnovení stránky) efekty neprehráva, len zmeny.
    const changed = before.phase !== undefined && (before.status !== status || before.key !== key)
    if (status === 'results') {
      if (changed) {
        const prev = board.current
        setDeltas(Object.fromEntries(g.players.map(p => [p.id, (prev[p.id] ?? p.rank) - p.rank])))
      }
      board.current = Object.fromEntries(g.players.map(p => [p.id, p.rank]))
    }
    if (!changed) return

    if (status === 'running') setCountdownTick(t => t + 1)
    if (status === 'locked') {
      if (g.isOwner || g.myAnswer) sfx().lock()
      else sfx().timeUp()
      haptic('tick')
    }
    if (status === 'results') {
      if (g.isOwner) sfx().results()
      else if (g.myPlayer && g.question?.correct && g.myAnswer === g.question.correct) {
        const streak = g.myStats?.streak ?? 0
        sfx().correct(); haptic('correct')
        if (streak >= 2) sfx().streak(streak)
        if (!reduced) void burstConfetti(0.8)
      } else if (g.myAnswer) { sfx().wrong(); haptic('wrong') }
    }
  }, [status, key, phase, reduced])

  // Nová obrazovka začína hore, nie tam, kam bola odrolovaná predošlá.
  useEffect(() => { window.scrollTo(0, 0) }, [phase, key])

  useWakeLock(!!gs && phase !== 'final' && (gs.isOwner || !!gs.myPlayer))

  // ── Render ──────────────────────────────────────────────────────────────────

  if (notFound || !code) {
    return (
      <Message icon="🔎" title="Takú hru sme nenašli">
        <p className="text-white/80">
          Kód <span className="font-mono font-bold text-white">{code || '–'}</span> neplatí. Skontroluj ho na obrazovke moderátora.
        </p>
        <a href={`/${lang}/herd-vote/join`} className="hv-btn-primary block w-full py-3">Zadať iný kód</a>
      </Message>
    )
  }
  if (loading || !gs) return <div className="hv-bg">{offline && <OfflineBanner />}<Spinner /></div>

  const screen = (() => {
    if (gs.isOwner) {
      if (phase === 'lobby') return <ModeratorLobby gs={gs} code={code} lang={lang} onRefresh={refresh} />
      if (phase === 'config' || phase === 'round_setup') return <ModeratorRoundSetup gs={gs} code={code} lang={lang} onRefresh={refresh} />
      if (phase === 'playing') return <ModeratorPlaying gs={gs} code={code} onRefresh={refresh} deltas={deltas} />
      return <ModeratorFinal gs={gs} code={code} lang={lang} reduced={reduced} onRefresh={refresh} />
    }

    if (!session || !gs.myPlayer) {
      if (session) return <PlayerWaiting message="Pripájame ťa do hry…" gs={gs} />
      if (wasHost) {
        return (
          <Message icon="🔑" title="Prihlás sa znova">
            <p className="text-white/80">Túto hru moderuješ ty, ale prihlásenie vypršalo. Hra aj skóre na teba čakajú.</p>
            <a href={`/auth?next=${encodeURIComponent(`/${lang}/herd-vote/play/${code}`)}`} className="hv-btn-primary block w-full py-3">Prihlásiť sa</a>
          </Message>
        )
      }
      return <JoinForm code={code} gs={gs} onJoined={join} />
    }

    if (phase === 'final') return <PlayerFinal gs={gs} playerId={session.id} reduced={reduced} />
    if (phase !== 'playing') return <PlayerLobby gs={gs} session={session} />
    if (!gs.round) return <PlayerWaiting message="Čakáme na prvú otázku…" gs={gs} />
    if (status === 'finished') return <PlayerWaiting message="Kolo sa skončilo. Čakáme na ďalšie…" gs={gs} />
    return <PlayerGame gs={gs} code={code} session={session} deltas={deltas} onRefresh={refresh} />
  })()

  return (
    <>
      {offline && <OfflineBanner />}
      {screen}
      <MuteButton />
      <CountdownFlash trigger={status === 'running' ? countdownTick : 0} reduced={reduced} />
    </>
  )
}
