'use client'
import { useEffect, useState } from 'react'
import { useRouter, useParams } from 'next/navigation'
import Link from 'next/link'
import { herdTexts } from '@/lib/herdvote/texts'
import { useAuth } from '@/hooks/useAuth'

export default function HerdVoteUpgradePage() {
  const params = useParams() as { lang?: string }
  const lang = params?.lang ?? 'sk'
  const t = herdTexts(lang).upgrade
  const { user } = useAuth()
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [cancelled, setCancelled] = useState(false)
  useEffect(() => { setCancelled(new URLSearchParams(window.location.search).get('payment') === 'cancelled') }, [])

  const startCheckout = async () => {
    if (!user) {
      router.push(`/auth?next=/${lang}/herd-vote/upgrade`)
      return
    }
    setLoading(true)
    setErr('')
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productSlug: 'herd-vote', lang }),
      })
      const data = await res.json()
      if (data.url) {
        window.location.href = data.url
      } else {
        setErr(t.failed)
        setLoading(false)
      }
    } catch {
      setErr(t.network)
      setLoading(false)
    }
  }

  return (
    <div className="hv-bg hv-particles min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-md space-y-6 animate-fade-in">

        {/* Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 hv-badge bg-purple-500/15 text-purple-300 border border-purple-500/20">
            <span>🐂</span><span>Herd Vote</span>
          </div>
          <h1 className="text-3xl font-black text-white">{t.title}</h1>
          <p className="hv-text-muted text-sm">
            {t.subtitle}
          </p>
        </div>

        {/* Pricing card */}
        <div className="hv-card-glow p-8 space-y-6">
          <div className="text-center space-y-1">
            <div className="text-5xl font-black text-white">{herdTexts(lang).price.fullPrice}</div>
            <div className="text-sm text-white/75">{t.once}</div>
          </div>

          <ul className="space-y-3 text-sm text-white/90">
            {t.features.map(f => (
              <li key={f} className="flex items-start gap-2">
                <span>{f}</span>
              </li>
            ))}
          </ul>

          {cancelled && !err && (
            <p role="status" className="text-center text-sm text-white/85">{t.cancelled}</p>
          )}
          {err && (
            <div role="alert" className="rounded-xl border border-red-400/50 bg-red-950/80 px-4 py-2 text-sm text-red-100 text-center">
              {err}
            </div>
          )}

          <button
            onClick={startCheckout}
            disabled={loading}
            className="hv-btn-primary w-full py-4 text-base font-black rounded-2xl"
          >
            {loading ? (
              <span className="flex items-center justify-center gap-2">
                <span className="w-5 h-5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                {t.redirecting}
              </span>
            ) : user ? t.buy : t.login}
          </button>

          <p className="text-xs text-white/70 text-center">
            {t.stripe}
          </p>
        </div>

        <div className="space-y-3 text-center">
          <Link href={`/${lang}/herd-vote/lobby`} className="block text-sm text-white underline underline-offset-4">{t.trial}</Link>
          <Link href={`/${lang}/herd-vote`}
            className="text-xs text-white/80 hover:text-white transition-colors">
            {t.back}
          </Link>
        </div>
      </div>
    </div>
  )
}
