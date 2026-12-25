import { supabaseClient } from '@/integrations/supabase/client'
import { channelFor, type HerdEvent } from './types'

/** Počúva správy hry. `onConnected` hovorí, či sa na ne dá práve spoľahnúť. */
export function subscribeToGame(
  code: string,
  onEvent: (event: HerdEvent) => void,
  onConnected: (connected: boolean) => void,
): () => void {
  try {
    const channel = supabaseClient
      .channel(channelFor(code))
      .on('broadcast', { event: 'herd-event' }, (message) => onEvent(message.payload as HerdEvent))
      .subscribe((status) => onConnected(status === 'SUBSCRIBED'))
    return () => { void supabaseClient.removeChannel(channel) }
  } catch {
    onConnected(false)
    return () => {}
  }
}
