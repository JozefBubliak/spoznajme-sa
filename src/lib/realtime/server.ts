// Broadcast zo servera cez Supabase Realtime REST API.
import type { HerdEvent } from './types'

class RealtimeServerImpl {
  async publish(channel: string, event: HerdEvent): Promise<void> {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
    if (!url || !key) return

    try {
      const res = await fetch(`${url}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': 'application/json' },
        // Téma je názov kanála bez predpony „realtime:“, inak správa nikomu nepríde.
        body: JSON.stringify({ messages: [{ topic: channel, event: 'herd-event', payload: event }] }),
        signal: AbortSignal.timeout(3000),
      })
      if (!res.ok) console.error('[realtime] broadcast failed:', res.status)
    } catch (error) {
      // Hra beží ďalej aj bez správy, klienti si stav načítajú sami.
      console.error('[realtime] broadcast failed:', error)
    }
  }
}

export const RealtimeServer = new RealtimeServerImpl()
