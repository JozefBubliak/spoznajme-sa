// Správy v kanáli hry. Kanál môže počúvať každý, preto nikdy nenesú otázky,
// správne odpovede ani mená: len oznámia, že sa má načítať nový stav.
export type HerdEvent =
  | { type: 'player:joined' | 'game:changed' | 'question:show' | 'timer:start' | 'round:lock' | 'round:results' | 'round:finish' }
  | { type: 'answer:count'; roundId: string; qIndex: number; count: number }

export function channelFor(gameCode: string): string {
  return `herd-game-${gameCode.toLowerCase()}`
}
