// Celá plná hra v skutočnom prehliadači: zaplatený moderátor na počítači, dvaja hráči na mobile.
// Spustenie: pozri e2e/herd-vote/README.md. Beží LEN proti lokálnej databáze.
import assert from 'node:assert/strict'
import { BASE, anon, click, db, finish, grantFull, ok, open, phone, post, problems, see, shot, sleep, user } from './_lib.mjs'

const started = Date.now()
try {
  const [hostSession, outsider] = await Promise.all([user('host'), user('outsider')])
  await grantFull(hostSession)
  const [host, jana, peto] = await Promise.all([
    open('moderátor', process.env.HV_HOST_PHONE ? phone : { viewport: { width: 1280, height: 800 } }, hostSession),
    open('Jana', phone),
    open('Peťo', phone),
  ])

  console.log('Založenie a vstup')
  await host.page.goto(`${BASE}/sk/herd-vote/lobby`)
  await click(host, /Vytvoriť hru/)
  await host.page.waitForURL(/\/play\/[A-Z0-9]{6}$/)
  const code = host.page.url().split('/').pop()
  await see(host, code)
  await shot(host, '01-moderator-lobby')
  ok(`hra ${code} vytvorená`)

  await peto.page.goto(`${BASE}/sk/herd-vote/play/XXXXXX`)
  await see(peto, /Takú hru sme nenašli/)
  await shot(peto, '02-neplatny-kod')
  ok('neplatný kód má zrozumiteľnú obrazovku')

  await jana.page.goto(`${BASE}/sk/herd-vote/join`)
  await jana.page.getByLabel('Kód hry').fill(` ${code.toLowerCase().slice(0, 3)}-${code.toLowerCase().slice(3)} `)
  await click(jana, /Pripojiť sa k hre/)
  await jana.page.getByLabel(/Tvoje meno/).fill('Jana')
  await shot(jana, '03-vstup')
  await click(jana, /Pripojiť sa/)
  await see(jana, /Si v hre/)
  await peto.page.goto(`${BASE}/sk/play/${code}`)
  await peto.page.getByLabel(/Tvoje meno/).fill(' JANA ')
  await click(peto, /Pripojiť sa/)
  await see(peto, /Toto meno už v hre niekto má/)
  ok('rovnaké meno je odmietnuté, aj inou veľkosťou písmen')
  await peto.page.getByLabel(/Tvoje meno/).fill('Peťo')
  await click(peto, /Pripojiť sa/)
  await see(host, 'V hre: 2 hráči')
  await shot(jana, '04-cakaren')
  ok('obaja hráči sú v čakárni a moderátor ich vidí')

  await jana.page.reload()
  await see(jana, /Si v hre/)
  ok('obnovenie stránky hráča ho neodhlási')

  console.log('Nastavenie')
  await click(host, /Všetci sú tu/)
  await see(host, 'Vyber kategórie')
  assert.equal(await host.page.evaluate(() => window.scrollY), 0, 'nová obrazovka má začínať hore')
  assert.equal(await host.page.getByText('Prázdna kategória').count(), 0)
  assert.equal(await host.page.getByText('Malá kategória').count(), 0)
  ok('kategórie bez dosť otázok sa neponúkajú')
  await click(host, /Skúšobná veda/)
  await click(host, /Skúšobný šport/)
  await shot(host, '05-kategorie')
  await click(host, /Pokračovať: 2 kolá/)
  await see(host, 'Nastavenie kôl')
  await host.page.reload()
  await see(host, /Kolo 1: Skúšobná veda/)
  ok('obnovenie stránky moderátora nestratí vybrané kategórie')
  await host.page.getByLabel('Počet otázok').fill('2')
  await host.page.getByLabel('Sekúnd na otázku').fill('8')
  await shot(host, '06-kola')
  await click(host, /Použiť pre všetky zvyšné kolá/)
  await see(host, 'Všetko je pripravené')
  await click(host, /Spustiť hru/)

  console.log('Hranie')
  const current = async () => {
    const { data: rounds } = await db.from('herd_rounds').select('*').eq('game_code', code).order('idx')
    const round = rounds.find((r) => !['ready', 'finished'].includes(r.status))
    const { data: q } = await db.from('herd_questions').select('*').eq('id', round.settings.questions[round.q_index]).single()
    return { round, q, right: q[`answer_${q.correct_answer.toLowerCase()}`], wrong: q[`answer_${q.correct_answer === 'A' ? 'b' : 'a'}`] }
  }
  const score = async (name) => (await db.from('herd_players').select('score').eq('game_code', code).eq('name', name).single()).data.score
  const stateOf = async (who) => who.page.evaluate(async (c) => {
    const s = JSON.parse(localStorage.getItem(`herd-session-${c}`))
    return (await fetch(`/api/games/${c}/state?playerId=${s.id}`, { headers: { 'x-herd-token': s.token } })).json()
  }, code)

  // Otázka 1: bezpečnosť, dvojitá odpoveď, dvojité bodovanie
  await see(jana, /Moderátor číta otázku/)
  let { round, q, right, wrong } = await current()
  await see(jana, q.question_text)
  assert.ok(await jana.page.getByRole('button', { name: right }).isDisabled(), 'pred spustením času sa nesmie dať odpovedať')
  await shot(jana, '07-citanie')
  assert.equal((await stateOf(jana)).question.correct, null)

  for (const path of ['config', 'lock-lobby', 'end', 'rematch', 'rounds/config', 'rounds/start', 'rounds/lock', 'rounds/next', 'rounds/results', 'rounds/skip', 'rounds/timer/start', 'rounds/timer/extend']) {
    const body = { roundId: round.id, index: 0, totalRounds: 1 }
    assert.equal((await post(`/${code}/${path}`, body, outsider)).status, 404, `cudzí prihlásený používateľ: ${path}`)
    assert.equal((await post(`/${code}/${path}`, body)).status, 401, `neprihlásený: ${path}`)
  }
  ok('hru neovláda nikto okrem jej moderátora (12 akcií × 2)')

  await click(host, /Spustiť čas/)
  await jana.page.getByRole('button', { name: right }).and(jana.page.locator(':enabled')).waitFor()
  const running = await stateOf(jana)
  assert.equal(running.question.correct, null)
  assert.ok(!JSON.stringify(running).includes('answerStats') && !JSON.stringify(running).includes('"pin"'))
  ok('správna odpoveď počas otázky neopustí server')

  const petoId = running.players.find((p) => p.name === 'Peťo').id
  const forged = { playerId: petoId, roundId: round.id, qIndex: 0, answer: 'A' }
  assert.equal((await post(`/${code}/answers`, forged)).status, 403)
  const janaSession = await jana.page.evaluate((c) => JSON.parse(localStorage.getItem(`herd-session-${c}`)), code)
  assert.equal((await post(`/${code}/answers`, { ...forged, token: janaSession.token })).status, 403)
  ok('nikto neodpovie za iného hráča')
  for (const table of ['herd_questions', 'herd_rounds', 'herd_answers', 'herd_players', 'herd_games']) {
    const { data } = await anon.from(table).select('*').limit(1)
    assert.ok(!data?.length, `verejný kľúč nesmie čítať ${table}`)
  }
  ok('verejným kľúčom sa z databázy nedá nič prečítať')

  await jana.page.getByRole('button', { name: right }).click()
  await see(jana, /Odpoveď je zapísaná/)
  await see(host, '1/2')
  await shot(jana, '08-odpovedane')
  await shot(host, '09-moderator-cas')
  const letters = { right: q.correct_answer, wrong: q.correct_answer === 'A' ? 'B' : 'A' }
  const again = await post(`/${code}/answers`, { playerId: janaSession.id, token: janaSession.token, roundId: round.id, qIndex: 0, answer: letters.wrong })
  assert.equal(again.body.answer, letters.right)
  ok('platí prvá odpoveď, druhá ju neprepíše')
  await peto.page.getByRole('button', { name: wrong }).click()
  await click(host, /Všetci odpovedali, uzamknúť/)
  await see(jana, /Správne!/)
  await see(peto, /Tentoraz nie/)
  await shot(peto, '10-nespravne')
  const twice = await Promise.all([1, 2, 3].map(() => post(`/${code}/rounds/results`, { roundId: round.id }, hostSession)))
  assert.ok(twice.every((r) => r.status === 200))
  const first = await score('Jana')
  assert.ok(first >= 1 && first <= 3, `Jana má po jednej otázke ${first} b`)
  assert.equal(await score('Peťo'), 0)
  await see(jana, 'Priebežné poradie')
  await shot(host, '11-moderator-vysledky')
  ok('trojité kliknutie na výsledky pripíše body iba raz')

  // Otázka 2: výpadok siete hráča, čas vyprší sám
  await click(host, /Ďalšia otázka/)
  await see(jana, 'Otázka 2/2')
  ;({ right } = await current())
  await peto.context.setOffline(true)
  await see(peto, /Spojenie vypadlo/)
  await shot(peto, '12-offline')
  await click(host, /Spustiť čas/)
  await jana.page.getByRole('button', { name: right }).click()
  await see(jana, /Odpoveď je zapísaná/)
  await peto.context.setOffline(false)
  await peto.page.getByRole('button', { name: right }).and(peto.page.locator(':enabled')).waitFor()
  await peto.page.getByText(/Spojenie vypadlo/).waitFor({ state: 'detached' })
  ok('hráč sa po výpadku siete sám vráti do bežiacej otázky')
  await see(host, 'Odpovede sú uzamknuté')
  await see(peto, 'Bez odpovede')
  ok('po vypršaní času sa odpovede uzamknú samé')
  await click(host, /Pripísať body/)
  await see(host, 'Priebežné poradie')
  await click(host, /Ukončiť kolo/)
  await see(jana, /Kolo sa skončilo/)
  await see(host, /Poradie po 1. kole/)

  // Medzi kolami: oneskorenec, návrat z iného telefónu, obnovenie moderátora
  const late = await open('Zuzka', phone)
  await late.page.goto(`${BASE}/sk/herd-vote/play/${code}`)
  await see(late, /Vstup je zavretý/)
  await host.page.getByText('Oneskorenci a koniec hry').click()
  await click(host, /Otvoriť vstup/)
  await late.page.getByLabel(/Tvoje meno/).fill('Zuzka')
  await click(late, /Pripojiť sa/)
  await see(late, /Kolo sa skončilo/)
  ok('oneskorenec čaká, kým ho moderátor pustí, a potom vstúpi')

  const { data: { session: hostNow } } = { data: { session: hostSession } }
  const hostState = await (await fetch(`${BASE}/api/games/${code}/state`, { headers: { Authorization: `Bearer ${hostNow.access_token}` } })).json()
  const pin = hostState.players.find((p) => p.name === 'Peťo').pin
  await peto.context.close()
  const peto2 = await open('Peťo (nový telefón)', phone)
  await peto2.page.goto(`${BASE}/sk/herd-vote/play/${code}`)
  await click(peto2, /Už hrám/)
  await peto2.page.getByLabel(/Meno, pod ktorým hráš/).fill('peťo')
  await peto2.page.getByLabel(/Kód na návrat/).fill(pin === '000000' ? '111111' : '000000')
  await click(peto2, /Vrátiť sa/)
  await see(peto2, /Kód na návrat nesedí/)
  await peto2.page.getByLabel(/Kód na návrat/).fill(pin)
  await shot(peto2, '13-navrat')
  await click(peto2, /Vrátiť sa/)
  await see(peto2, /Kolo sa skončilo/)
  ok('návrat z iného telefónu funguje len so správnym kódom')

  await host.page.reload()
  await see(host, /Poradie po 1. kole/)
  ok('obnovenie stránky moderátora uprostred hry nič nepokazí')

  // Kolo 2: preskočenie otázky, posledná otázka, koniec
  await click(host, /Spustiť kolo 2/)
  await see(jana, 'Otázka 1/2')
  await click(host, /Preskočiť otázku/)
  await see(jana, 'Otázka 2/2')
  ok('otázka sa dá preskočiť')
  ;({ right } = await current())
  await click(host, /Spustiť čas/)
  await jana.page.getByRole('button', { name: right }).click()
  await click(host, /Pridať 10 sekúnd/)
  await peto2.page.getByRole('button', { name: right }).click()
  await see(host, '2/3')
  await click(host, /Uzamknúť odpovede/)
  await click(host, /Pripísať body/)
  await see(jana, /3 v rade/)
  await click(host, /Ukončiť hru a vyhlásiť víťaza/)
  await see(jana, /Víťazstvo je tvoje/)
  await see(jana, '3/3')
  await shot(jana, '14-vitaz')
  await see(host, 'Kto vyhral?')
  for (let i = 0; i < 3; i++) await host.page.getByRole('button', { name: /Odhaliť/ }).click()
  await see(host, 'Konečné poradie')
  await sleep(2500)
  await shot(host, '15-podium')
  await jana.page.reload()
  await see(jana, /1\. miesto/)
  ok('pódium a osobné štatistiky zostanú aj po obnovení stránky')
  const mine = (who) => who.calls.filter((c) => /state|answers|players/.test(c)).length
  const perPlayer = mine(jana)
  const minutes = (Date.now() - started) / 60000

  await click(host, /Odveta/)
  await see(host, 'V hre: 3 hráči')
  await see(jana, /Si v hre/)
  const { data: reset } = await db.from('herd_players').select('score').eq('game_code', code)
  assert.ok(reset.every((p) => p.score === 0))
  ok('odveta: tí istí hráči, nulové skóre, nikto sa nemusí znova pripájať')

  assert.deepEqual(problems, [], 'chyby v konzole prehliadača')
  ok('žiadna chyba v konzole prehliadača')
  console.log(`\nHotovo za ${Math.round((Date.now() - started) / 1000)} s. Jana poslala ${perPlayer} volaní za ${minutes.toFixed(1)} min (2 kolá, 4 otázky).`)
  await finish()
} catch (err) {
  await finish(err)
}
