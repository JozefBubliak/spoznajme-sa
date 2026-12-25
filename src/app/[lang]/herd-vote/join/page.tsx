'use client'
import { useState } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { herdTexts } from '@/lib/herdvote/texts'
import { normalizeCode } from '@/lib/herdvote/rules'

export default function HerdVoteJoinPage() {
  const router = useRouter()
  const params = useParams() as { lang?: string }
  const lang = params?.lang ?? 'sk'
  const t = herdTexts(lang).entry
  const [code, setCode] = useState('')

  const go = () => {
    const c = normalizeCode(code)
    if (c.length >= 4) router.push(`/${lang}/herd-vote/play/${c}`)
  }

  return (
    <div className="hv-bg hv-particles min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-6 animate-fade-in">
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-2 hv-badge bg-purple-500/15 text-purple-300 border border-purple-500/20">
            <span>🐂</span><span>Herd Vote</span>
          </div>
          <h1 className="text-3xl font-black text-white">{t.joinTitle}</h1>
          <p className="text-white/85 text-sm">{t.joinText}</p>
        </div>

        <div className="hv-card-glow p-6 space-y-4">
          <input
            autoFocus
            value={code}
            onChange={e => setCode(e.target.value.toUpperCase())}
            onKeyDown={e => e.key === 'Enter' && go()}
            placeholder="AB12CD"
            maxLength={12}
            aria-label={t.codeLabel}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            className="hv-input w-full px-4 py-4 text-center text-3xl font-black font-mono tracking-[0.2em]"
          />
          <button
            onClick={go}
            disabled={normalizeCode(code).length < 4}
            className="hv-btn-primary w-full py-4 text-lg font-black"
          >
            {t.joinButton}
          </button>
        </div>
      </div>
    </div>
  )
}
