'use client'

import { Suspense } from 'react'
import PlayApp from '@/components/PlayApp'

export default function Page() {
  return (
    <Suspense fallback={null}>
      <PlayApp />
    </Suspense>
  )
}
