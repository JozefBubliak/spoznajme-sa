'use client'
// /sk/herd-vote/lobby: moderátor tu založí hru alebo sa vráti k rozohratej.
// Hráči sem nechodia, pripájajú sa kódom alebo cez QR.
import { useCallback, useEffect, useState } from 'react'
import { useRouter, useParams } from 'next/navigation'
import Link from 'next/link'
import AccessGate from '@/components/AccessGate'
import { errorMessage } from '@/lib/herdvote/messages'
import { plural } from '@/lib/herdvote/rules'
import { herdTexts } from '@/lib/herdvote/texts'
import Pricing from '../_Pricing'

type Game = { code: string; phase: string; playerCount: number }
type Lobby = { games: Game[]; access: 'full' | 'trial' | 'trial-open' | 'used'; trialCode?: string }

const PAYMENT_POLL_MS = 4000
const PAYMENT_SLOW_AFTER = 8
const PAYMENT_POLLS = 30

function LobbyContent({ lang }: { lang: string }) {
  const router = useRouter()
  const t = herdTexts(lang).lobby

  const [lobby, setLobby] = useState<Lobby | null>(null)
  const [loadErr, setLoadErr] = useState(false)
  const [creating, setCreating] = useState(false)
  const [err, setErr] = useState('')
  const [justPaid, setJustPaid] = useState(false)
  const [polls, setPolls] = useState(0)
  useEffect(() => { setJustPaid(new URLSearchParams(window.location.search).get('payment') === 'success') }, [])

  const load = useCallback(async () => {
    setLoadErr(false)
    try {
      const r = await fetch('/api/games/active', { cache: 'no-store' })
      if (!r.ok) throw new Error()
      setLobby(await r.json())
    } catch { setLoadErr(true) }
  }, [])
  useEffect(() => { void load() }, [load])

  // Po platbe potvrdenie chvíľu trvá. Dovtedy neponúkame skúšobnú hru ani ďalšiu platbu.
  const waiting = justPaid && !!lobby && lobby.access !== 'full'
  useEffect(() => {
    if (!waiting || polls >= PAYMENT_POLLS) return
    const timer = setTimeout(() => { void load(); setPolls(n => n + 1) }, PAYMENT_POLL_MS)
    return () => clearTimeout(timer)
  }, [waiting, polls, load])

  const createGame = async (trial: boolean) => {
    setCreating(true)
    setErr('')
    try {
      const r = await fetch('/api/games', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trial }),
      })
      const d = await r.json().catch(() => ({}))
      if (r.ok && d.gameCode) {
        router.push(`/${lang}/herd-vote/play/${d.gameCode}`)
        return
      }
      setErr(errorMessage(d.error, lang))
      void load()
    } catch {
      setErr(errorMessage('NETWORK', lang))
    }
    setCreating(false)
  }

  const buyLink = (primary: boolean) => (
    <Link href={`/${lang}/herd-vote/upgrade`} className={`${primary ? 'hv-btn-primary font-black' : 'hv-btn-secondary'} block w-full rounded-2xl py-4 text-center text-base`}>
      {t.buy}
    </Link>
  )
  const spinner = <span aria-hidden className="mx-auto block h-8 w-8 animate-spin rounded-full border-2 border-white/40 border-t-white" />

  const offer = (() => {
    if (loadErr && !lobby) {
      return (
        <>
          <p role="alert" className="font-semibold text-white">{t.loadError}</p>
          <button type="button" onClick={load} className="hv-btn-secondary w-full py-3">{t.retry}</button>
        </>
      )
    }
    if (!lobby) return <div role="status" className="space-y-3 text-sm text-white/85">{spinner}<p>{t.loading}</p></div>
    if (waiting) {
      return (
        <div role="status" className="space-y-3">
          {polls < PAYMENT_POLLS && spinner}
          <h2 className="font-sans text-lg font-bold tracking-normal text-white">{t.waitTitle}</h2>
          <p className="text-sm text-white/85">{polls < PAYMENT_SLOW_AFTER ? t.waitText : t.waitLong}</p>
        </div>
      )
    }
    if (lobby.access === 'full') {
      return (
        <button type="button" onClick={() => createGame(false)} disabled={creating} className="hv-btn-primary w-full rounded-2xl py-4 text-base font-black">
          {creating ? t.creating : t.create}
        </button>
      )
    }
    if (lobby.access === 'trial') {
      return (
        <>
          <h2 className="font-sans text-lg font-bold tracking-normal text-white">{t.trialTitle}</h2>
          <Pricing lang={lang} />
          <button type="button" onClick={() => createGame(true)} disabled={creating} className="hv-btn-primary w-full rounded-2xl py-4 text-base font-black">
            {creating ? t.creating : t.trialStart}
          </button>
          {buyLink(false)}
        </>
      )
    }
    if (lobby.access === 'trial-open') {
      return (
        <>
          <h2 className="font-sans text-lg font-bold tracking-normal text-white">{t.openTitle}</h2>
          <p className="text-sm text-white/85">{t.openText}</p>
          <Link href={`/${lang}/herd-vote/play/${lobby.trialCode}`} className="hv-btn-primary block w-full rounded-2xl py-4 text-center text-base font-black">{t.openButton}</Link>
          {buyLink(false)}
        </>
      )
    }
    return (
      <>
        <h2 className="font-sans text-lg font-bold tracking-normal text-white">{t.usedTitle}</h2>
        <p className="text-sm text-white/85">{t.usedText}</p>
        {buyLink(true)}
        <Pricing lang={lang} />
      </>
    )
  })()

  const games = (lobby?.games ?? []).filter(g => g.code !== lobby?.trialCode)

  return (
    <div className="mx-auto max-w-lg space-y-6 px-5 py-12">
      <div className="hv-card-glow space-y-5 p-6 text-center sm:p-8">
        <div aria-hidden className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-purple-500/20 bg-purple-500/20 text-3xl">🎮</div>
        <div>
          <h1 className="text-2xl font-black text-white">{t.title}</h1>
          <p className="mt-1 text-sm text-white/85">{t.text}</p>
        </div>
        {err && <div role="alert" className="rounded-xl border border-red-400/50 bg-red-950/80 px-4 py-2 text-sm text-red-100">{err}</div>}
        {offer}
      </div>

      {games.length > 0 && (
        <section className="space-y-3">
          <h2 className="px-1 font-sans text-xs font-semibold uppercase tracking-widest text-white/85">{t.active}</h2>
          {games.map(g => (
            <Link key={g.code} href={`/${lang}/herd-vote/play/${g.code}`} className="hv-card flex items-center gap-4 p-4 transition-all hover:border-purple-500/30">
              <div className="min-w-0 flex-1">
                <div className="font-mono text-lg font-black tracking-[0.2em] text-white">{g.code}</div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-white/85">
                  <span>{t.phases[g.phase as keyof typeof t.phases] ?? g.phase}</span>
                  <span>· {plural(g.playerCount, t.playerForms[0], t.playerForms[1], t.playerForms[2])}</span>
                </div>
              </div>
              <span className="hv-btn-secondary px-3 py-1.5 text-xs">{t.open}</span>
            </Link>
          ))}
        </section>
      )}

      <p className="text-center text-sm text-white/85">
        {t.joinHint}{' '}
        <Link href={`/${lang}/herd-vote/join`} className="text-white underline underline-offset-2 hover:text-purple-200">{t.joinLink}</Link>
      </p>
    </div>
  )
}

export default function HerdVoteLobbyPage() {
  const params = useParams() as { lang?: string }
  const lang = params?.lang ?? 'sk'
  return (
    <AccessGate productSlug="herd-vote" lang={lang} loginOnly>
      <LobbyContent lang={lang} />
    </AccessGate>
  )
}
