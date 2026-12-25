// Skontroluje otázky v scripts/herd-vote/otazky/*.txt a vyrobí z nich migráciu.
// Riadok: otázka|správna odpoveď|zlá|zlá|zlá|zaujímavosť. Poradie možností sa premieša, vždy rovnako.
// Spustenie: node scripts/herd-vote/otazky-do-sql.mjs
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'

const DIR = new URL('./otazky/', import.meta.url)
const OUT = new URL('../../supabase/migrations/20261225_herd_vote_otazky.sql', import.meta.url)
const hash = (s) => createHash('sha256').update(s).digest()
const errors = []
const seen = new Set()
const letters = { A: 0, B: 0, C: 0, D: 0 }
const sets = new Map()
let set

for (const file of readdirSync(DIR).filter((f) => f.endsWith('.txt')).sort()) {
  readFileSync(new URL(file, DIR), 'utf8').split(/\r?\n/).forEach((line, i) => {
    const at = `${file}:${i + 1}`
    if (!line.trim()) return
    if (line.startsWith('# ')) { sets.set(line.slice(2).trim(), set = []); return }
    const p = line.split('|').map((x) => x.trim())
    if (p.length !== 6 || p.some((x) => !x)) return errors.push(`${at} nemá 6 vyplnených častí`)
    const [q, ...rest] = p
    const answers = rest.slice(0, 4)
    if (/[\u00AD\u200B]/.test(line)) errors.push(`${at} skrytý znak`)
    if (new Set(answers.map((a) => a.toLowerCase())).size !== 4) errors.push(`${at} opakovaná možnosť`)
    if (seen.has(q.toLowerCase())) errors.push(`${at} opakovaná otázka`)
    if (q.length > 140 || answers.some((a) => a.length > 60)) errors.push(`${at} pridlhý text`)
    seen.add(q.toLowerCase())
    const order = answers.map((a) => [hash(q + a).toString('hex'), a]).sort().map((x) => x[1])
    const correct = 'ABCD'[order.indexOf(answers[0])]
    letters[correct]++
    set.push([q, ...order, correct, rest[4]])
  })
}
for (const [name, rows] of sets) if (rows.length !== 20) errors.push(`${name}: ${rows.length} otázok namiesto 20`)
if (errors.length) { console.error(errors.join('\n')); process.exit(1) }

const lit = (s) => `'${s.replaceAll("'", "''")}'`
const values = [...sets].flatMap(([name, rows]) => rows.map((r) => `  (${[name, ...r].map(lit).join(', ')})`)).join(',\n')
writeFileSync(OUT, `-- Nové otázky Herd Vote: ${sets.size} kategórií, ${seen.size} otázok. Vyrobené skriptom scripts/herd-vote/otazky-do-sql.mjs.
-- Dá sa spustiť opakovane: otázku, ktorá už v databáze je, nepridá. Nič nemaže ani neprepisuje.
begin;

create temp table nove_otazky (kategoria text, otazka text, a text, b text, c text, d text, spravna text, fakt text) on commit drop;
insert into nove_otazky values
${values};

-- Kategórie pridal katalóg 20260412093000. Ak niektorá chýba, zastav sa a nič nezapíš.
do $$
declare chyba text;
begin
  select string_agg(distinct n.kategoria, ', ') into chyba
  from nove_otazky n where not exists (select 1 from public.herd_categories c where c.name = n.kategoria);
  if chyba is not null then raise exception 'Chýbajú kategórie: %', chyba; end if;
end $$;

insert into public.herd_questions
  (category, category_id, question_text, answer_a, answer_b, answer_c, answer_d, correct_answer, fun_fact, locale, classic)
select n.kategoria, c.id, n.otazka, n.a, n.b, n.c, n.d, n.spravna, n.fakt, 'sk', true
from nove_otazky n
join lateral (select id from public.herd_categories where name = n.kategoria order by is_active desc, id limit 1) c on true
where not exists (select 1 from public.herd_questions q where lower(trim(q.question_text)) = lower(trim(n.otazka)));

commit;
`)
console.log(`${sets.size} kategórií, ${seen.size} otázok, správne odpovede`, letters)
