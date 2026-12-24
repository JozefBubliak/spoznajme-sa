// Kódy chýb z API → vety pre ľudí.
const MESSAGES: Record<string, string> = {
  NETWORK: 'Nepodarilo sa spojiť so serverom. Skontroluj internet a skús to znova.',
  UNAUTHORIZED: 'Prihlásenie vypršalo. Prihlás sa znova a hra bude pokračovať.',
  NO_ACCESS: 'Na moderovanie hry potrebuješ zakúpený prístup.',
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

export function errorMessage(code: unknown): string {
  return MESSAGES[String(code)] ?? MESSAGES.SERVER
}
