'use client'
// /sk/herd-vote/play/[code]
// Uses the same _Join.tsx orchestrator as the main play route
import { useParams } from 'next/navigation'
import { normalizeCode } from '@/lib/herdvote/rules'
import GameScreen from '@/app/[lang]/play/[code]/_Join'

export default function HerdVotePlayPage() {
  const params = useParams() as { code?: string; lang?: string }
  return (
    <GameScreen
      code={normalizeCode(params?.code)}
      lang={String(params?.lang || 'sk')}
    />
  )
}
