# Herd Vote — ako hra funguje

> Posledná revízia: 2026-12-24. Popisuje skutočný stav kódu.

Skupinový kvíz: **moderátor** (prihlásený, veľká obrazovka) a **hráči** (bez účtu, na mobile cez kód alebo QR).

## Priebeh

`lobby → config → round_setup → playing → final` (stĺpec `herd_games.phase`)

| Fáza | Moderátor | Hráč |
|---|---|---|
| `lobby` | ukazuje kód a QR, vidí hráčov | zadá meno, čaká |
| `config` | vyberie kategórie, každá = jedno kolo | čaká |
| `round_setup` | počet otázok, čas, body pre každé kolo | čaká |
| `playing` | spúšťa čas, uzamyká, pripisuje body, preskakuje | odpovedá |
| `final` | odhaľuje pódium, môže dať odvetu | vidí svoje miesto a štatistiku |

Stav otázky (`herd_rounds.status`): `ready → shown → running → locked → results → shown … → finished`.
Každý prechod sa v databáze urobí len z očakávaného stavu, takže dvojité kliknutie nič nepokazí a body sa pripíšu raz.

## Pravidlá

- Limity sú na jednom mieste: `src/lib/herdvote/rules.ts` (50 hráčov, 20 kôl, 20 otázok v kole, 5–120 s).
- **Klasické body:** správna odpoveď + bonus za rýchlosť + bonus za sériu správnych odpovedí (najviac 5).
- **Poradové body:** najviac dostane najrýchlejšia správna odpoveď.
- Platí prvá odpoveď. Po vypršaní času sa prijíma ešte 1 s (pomalá sieť), potom sa otázka uzamkne sama.
- Hráči s rovnakým skóre majú rovnaké miesto.
- Rovnaké meno v jednej hre nejde použiť dvakrát (nezáleží na veľkosti písmen).
- Kto otvorí hru na inom telefóne, vráti sa menom a 6-miestnym kódom, ktorý mu ukáže moderátor.
- Kategória sa ponúka, ak má aspoň 5 otázok. Otázky sa v hre opakujú, až keď sa minú nepoužité.

## Čo je zadarmo a čo za 9 €

Rozhodnutie majiteľa z 24. 12. 2026: jedna krátka hra zadarmo, plná hra 9 € jednorazovo. Hráči neplatia nikdy.

| | Skúšobná hra | Plná hra |
|---|---|---|
| Počet | jedna na účet moderátora | neobmedzene, aj odvety |
| Dĺžka | 1 kolo, najviac 5 otázok (asi 5 minút) | do 20 kôl po 20 otázok |
| Hráči | do 50 | do 50 |

- Dĺžku určuje `TRIAL_LIMITS` v `rules.ts`. Rovnaké čísla sú v textoch, zhodu stráži test.
- Nárok je riadok `herd-vote-trial` v `user_entitlements`. Tabuľka dovolí jeden riadok na účet a produkt, takže ani súbežné
  požiadavky nedajú dve hry. Netreba na to novú migráciu.
- Úroveň hry (`full` / `trial` / `none`) počíta server pri každom nastavení a odvete z platby, nie z údajov v požiadavke
  (`src/app/api/games/_access.ts`). Kto zaplatí počas skúšobnej, má tú istú hru hneď plnú.
- Rozohratá skúšobná hra nevyprší, moderátor sa k nej vie vrátiť. Predčasné ukončenie ju však minie.
- Zaplatený účet skúšobný nárok nikdy nemíňa. Pri výpadku databázy server radšej ohlási chybu.
- Neplatiaci nevie znova použiť ani svoju staršiu hru spred tejto zmeny (`none`).
- Ak by server spadol presne medzi nárokom a založením hry, nárok ostane minutý. Vráti ho zmazanie riadku `herd-vote-trial`.
- `NEXT_PUBLIC_TESTING_MODE=true` dá plnú hru každému prihlásenému. **Na produkcii musí byť vypnuté**, inak sa nič nepredá.

## Bezpečnosť

- Každú akciu moderátora overuje `src/app/api/games/_host.ts`: prihlásenie a vlastníctvo hry. Cudzia hra = 404.
- Hráč sa preukazuje podpísaným tokenom (`src/app/api/games/_token.ts`), nestačí poznať jeho ID.
- Správna odpoveď odíde zo servera až po uzamknutí otázky. Realtime správy neobsahujú otázky, odpovede ani mená.
- Migrácia `20261224_herd_vote_hardening.sql` zavrie tabuľky hry pre verejný kľúč a pridá poistky proti duplicitám.
  **Na produkcii sa musí spustiť ručne, a to až po nasadení tejto verzie hry.** Staršia verzia by po nej moderátorovi
  hlásila „Hra nenájdená“. Nová hra funguje aj bez migrácie, no dovtedy je ochrana tabuliek neoverená:
  kto by smel v databáze meniť vlastnú hru priamo, vedel by obísť aj limit skúšobnej hry. Preto ju spusti hneď po nasadení.

## Spojenie

Zmeny chodia cez Supabase Realtime (broadcast, kanál hry). Pri výpadku sa stav sťahuje náhradne; intervaly sú
v `src/lib/pollDelay.ts`. Skrytá karta sa nepýta vôbec. Čas na otázku sa ráta podľa hodín servera.

Merané v prehliadači (24. 12. 2026, 2 otázky v bežnom tempe, asi 85 s): hráč 56 → 12 načítaní stavu, moderátor 55 → 13.

## Súbory

| Čo | Kde |
|---|---|
| Obrazovky hry | `src/app/[lang]/play/[code]/_Join.tsx`, zvuky a prezývky `_fx.ts`, QR `_Qr.tsx` |
| Stav a spojenie | `src/app/[lang]/play/[code]/_useGame.ts` |
| Pravidlá, body, texty chýb | `src/lib/herdvote/{rules,scoring,messages}.ts` |
| Server | `src/app/api/games/**` |
| Úvod, lobby, platba | `src/app/[lang]/herd-vote/**` |

`/[lang]/apps/herd-vote/**` je stará cesta, presmerúva sa na `/herd-vote`.

## Poradie spustenia

1. Over v databáze, že existuje tabuľka `user_entitlements` (migrácia `20260525_user_entitlements.sql`), a vypni testovací režim.
2. Nasaď kód.
3. Hneď potom spusti `20261224_herd_vote_hardening.sql`.
4. Nové otázky pridá `20261225_herd_vote_otazky.sql` (25 kategórií po 20 otázok). Poradie nerozhoduje, dá sa spustiť opakovane.
   Zdroj otázok je `scripts/herd-vote/otazky/*.txt`, migráciu z neho vyrobí `node scripts/herd-vote/otazky-do-sql.mjs`.

## Testy

- Pravidlá: `npm test`
- Celá hra v prehliadači na lokálnej databáze: [e2e/herd-vote/README.md](../e2e/herd-vote/README.md)
