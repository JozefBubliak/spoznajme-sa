// Kódy chýb z API → vety pre ľudí.
const MESSAGES: Record<string, string> = {
  NETWORK: 'Nepodarilo sa spojiť so serverom. Skontroluj internet a skús to znova.',
  UNAUTHORIZED: 'Prihlásenie vypršalo. Prihlás sa znova a hra bude pokračovať.',
  NO_ACCESS: 'Na toto potrebuješ plnú hru za 9 € jednorazovo.',
  TRIAL_USED: 'Skúšobná hra bola na tomto účte už využitá. Plná hra stojí 9 € jednorazovo.',
  TRIAL_LIMIT: 'Skúšobná hra má 1 kolo s 5 otázkami. Viac ponúka plná hra za 9 €.',
  TRIAL_BUSY: 'Skúšobná hra sa práve pripravuje. Skús to o chvíľu znova.',
  GAME_NOT_FOUND: 'Táto hra neexistuje alebo ju vedie niekto iný.',
  NAME_REQUIRED: 'Zadaj svoje meno alebo názov tímu.',
  NAME_TAKEN: 'Toto meno už v hre niekto má. Zvoľ si iné.',
  WRONG_PIN: 'Kód na návrat nesedí. Pozri si ho u moderátora.',
  LOBBY_LOCKED: 'Moderátor už zavrel vstup do hry.',
  GAME_OVER: 'Táto hra sa už skončila.',
  GAME_FULL: 'Hra je plná.',
  NO_PLAYERS: 'Najprv sa musí pripojiť aspoň jeden hráč.',
  BAD_PLAYER: 'Tvoje pripojenie už neplatí. Pripoj sa znova.',
  BAD_INPUT: 'Niektorý údaj nie je správny. Skontroluj nastavenie.',
  ROUND_CLOSED: 'Odpovede sú už uzamknuté.',
  TIME_UP: 'Čas vypršal.',
  WRONG_STATE: 'Hra je už o krok ďalej. Obrazovka sa obnovila.',
  NOT_ENOUGH_QUESTIONS: 'V tejto kategórii nie sú žiadne otázky. Vyber inú.',
  SERVER: 'Na serveri sa niečo pokazilo. Skús to o chvíľu znova.',
}

// Anglicky zatiaľ len to, čo sa môže stať pred začiatkom hry.
const MESSAGES_EN: Record<string, string> = {
  NETWORK: "We couldn't reach the server. Check your connection and try again.",
  UNAUTHORIZED: 'Your session has expired. Please sign in again.',
  NO_ACCESS: 'You need the full game for this, a one-time €9.',
  TRIAL_USED: 'This account has already used its trial game. The full game is a one-time €9.',
  TRIAL_LIMIT: 'The trial game has 1 round with 5 questions. The full game for €9 has more.',
  TRIAL_BUSY: 'Your trial game is being prepared. Try again in a moment.',
  SERVER: 'Something went wrong on our side. Please try again in a moment.',
}

export function errorMessage(code: unknown, lang = 'sk'): string {
  if (lang !== 'sk' && lang !== 'cs') return MESSAGES_EN[String(code)] ?? MESSAGES_EN.SERVER
  return MESSAGES[String(code)] ?? MESSAGES.SERVER
}
