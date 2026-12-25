# Skúška celej hry Herd Vote

Moderátor na počítači a hráči na mobile odohrajú v skutočnom Chrome celú hru vrátane obnovenia stránky,
výpadku siete, zlého kódu, neskorého príchodu a odvety (`run.mjs`). Druhá skúška (`trial.mjs`) overí, že skúšobná hra
zadarmo je jedna na účet, krátka a že platba všetko odomkne. Beží **len na lokálnej databáze**, skript iné adresy odmietne.

Treba Docker a Chrome. V `.env.local` musia byť lokálne hodnoty (vypíše ich `npx supabase status` v tomto priečinku):
`NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
`NEXT_PUBLIC_TESTING_MODE=false`. Pozor, neprepíš si pritom produkčný `.env.local`.

```bash
(cd e2e/herd-vote && npx supabase start)
bash e2e/herd-vote/setup-db.sh
npm run build && npx next start -p 3100   # v druhom okne
npm run test:herd-vote                    # HV_SHOTS=priečinok uloží snímky, HV_HOST_PHONE=1 dá aj moderátorovi mobil
(cd e2e/herd-vote && npx supabase stop)
```
