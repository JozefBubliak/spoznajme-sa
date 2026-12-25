// Skúšobná hra zadarmo: jedna na účet, jej dĺžku stráži server, platba všetko odomkne.
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { BASE, clientOf, click, db, finish, grantFull, ok, open, phone, post, problems, see, shot, sleep, user } from './_lib.mjs'

const gamesOf = async (s) => (await db.from('herd_games').select('code, settings, phase').eq('owner_id', s.user.id)).data
const claimsOf = async (s) => (await db.from('user_entitlements').select('id').eq('user_id', s.user.id).eq('product_slug', 'herd-vote-trial')).data.length
const categoryId = async () => (await db.from('herd_categories').select('id').eq('slug', 'veda').single()).data.id

/** Požiadavka, ktorej telo príde až po zavolaní finish(). */
function slowPost(path, body, session) {
  const text = JSON.stringify(body)
  let done
  const result = new Promise((resolve, reject) => {
    const r = request(`${BASE}/api/games${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': text.length, Authorization: `Bearer ${session.access_token}` },
    }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)) })
    r.on('error', reject)
    r.write(text.slice(0, 1))
    done = () => r.end(text.slice(1))
  })
  return { finish: () => done(), result }
}

try {
  const [host, racer, payer, buyer] = await Promise.all(['trial', 'racer', 'payer', 'buyer'].map(user))
  await grantFull(payer)

  console.log('Nárok na serveri')
  assert.deepEqual(await post('', {}, racer), { status: 402, body: { error: 'NO_ACCESS' } })
  assert.equal(await claimsOf(racer), 0)
  const race = await Promise.all(Array.from({ length: 12 }, () => post('', { trial: true }, racer)))
  const raced = await gamesOf(racer)
  assert.equal(raced.length, 1, 'súbežné požiadavky založili viac hier')
  assert.ok(race.some((r) => r.status === 200) && race.every((r) => r.status !== 200 || r.body.gameCode === raced[0].code))
  assert.ok(race.every((r) => [200, 402, 409].includes(r.status)))
  ok('12 súbežných pokusov založí jedinú skúšobnú hru')
  assert.equal((await post('', { trial: true }, racer)).body.gameCode, raced[0].code)
  ok('kým hra neskončí, ďalší pokus vráti tú istú')

  const own = clientOf(racer)
  await own.from('user_entitlements').delete().eq('user_id', racer.user.id)
  await own.from('user_entitlements').insert({ user_id: racer.user.id, product_slug: 'herd-vote' })
  await own.from('herd_games').update({ settings: {}, phase: 'final' }).eq('owner_id', racer.user.id)
  assert.equal(await claimsOf(racer), 1)
  assert.equal((await db.from('user_entitlements').select('id').eq('user_id', racer.user.id)).data.length, 1)
  assert.deepEqual((await gamesOf(racer))[0].settings, { trial: true })
  ok('používateľ si nárok ani hru nevie prepísať priamo v databáze')

  for (let i = 0; i < 3; i++) assert.equal((await post('', { trial: true }, payer)).status, 200)
  assert.equal(await claimsOf(payer), 0)
  assert.ok((await gamesOf(payer)).length === 3 && (await gamesOf(payer)).every((g) => !g.settings.trial))
  ok('zaplatený účet zakladá plné hry a skúšobnú si neminie')

  // Hra spred zavedenia platby: neplatiaci ju nesmie použiť ako náhradu plnej.
  await db.from('herd_games').insert({ code: `OLD${Date.now() % 1000}`.padEnd(6, 'X'), owner_id: racer.user.id, phase: 'final' })
  const old = (await gamesOf(racer)).find((g) => !g.settings.trial).code
  assert.equal((await post(`/${old}/rematch`, {}, racer)).status, 402)
  ok('stará hra bez platby nedovolí odvetu')

  console.log('Skúšobná hra v prehliadači')
  const [mod, jana, english] = await Promise.all([
    open('moderátor', process.env.HV_HOST_PHONE ? phone : { viewport: { width: 1280, height: 800 } }, host),
    open('Jana', phone),
    open('anglický moderátor', phone, buyer),
  ])
  await mod.page.goto(`${BASE}/sk/herd-vote/lobby`)
  await see(mod, 'Prvá krátka hra je zadarmo')
  await see(mod, '1 kolo, 5 otázok, kategóriu si vyberieš')
  await see(mod, '9 €')
  await shot(mod, 't1-ponuka')
  await english.page.goto(`${BASE}/en/herd-vote/lobby`)
  await see(english, 'Your first short game is free')
  await see(english, '€9')
  await shot(english, 't2-ponuka-en')
  ok('pred začiatkom je po slovensky aj anglicky jasné, čo je zadarmo a čo za 9 €')

  await click(mod, /Začať skúšobnú hru zadarmo/)
  await mod.page.waitForURL(/\/play\/[A-Z0-9]{6}$/)
  const code = mod.page.url().split('/').pop()
  await see(mod, /Skúšobná hra zadarmo/)
  await jana.page.goto(`${BASE}/sk/herd-vote/play/${code}`)
  await jana.page.getByLabel(/Tvoje meno/).fill('Jana')
  await click(jana, /Pripojiť sa/)
  await see(jana, /Si v hre/)
  await see(mod, 'V hre: 1 hráč')
  ok('hráč vstúpi bez účtu a bez platby')
  await click(mod, /Všetci sú tu/)
  await see(mod, 'Vyber kategóriu')
  assert.equal((await post(`/${code}/config`, { totalRounds: 2 }, host)).status, 402)
  assert.equal((await post(`/${code}/config`, { totalRounds: 20, trial: false, level: 'full' }, host)).status, 402)
  await click(mod, /Skúšobná veda/)
  await click(mod, /Skúšobný šport/)
  await shot(mod, 't3-kategoria')
  await click(mod, /Pokračovať: 1 kolo/)
  await see(mod, /Kolo 1: Skúšobný šport/)
  const cat = await categoryId()
  assert.equal((await post(`/${code}/rounds/config`, { index: 1, categoryId: cat, questions: 5 }, host)).status, 400)
  const asked = await post(`/${code}/rounds/config`, { index: 0, categoryId: cat, questions: 20, questionSeconds: 30 }, host)
  assert.equal(asked.body.questions, 5)
  ok('server nepustí druhé kolo ani viac než 5 otázok')
  await mod.page.reload()
  await see(mod, 'Všetko je pripravené')

  const slow = ['config', 'rounds/config'].map((p) => slowPost(`/${code}/${p}`, p === 'config' ? { reset: true } : { index: 0, categoryId: cat, questions: 5 }, host))
  await sleep(300)
  await click(mod, /Spustiť hru/)
  await see(jana, 'Otázka 1/5')
  slow.forEach((s) => s.finish())
  assert.deepEqual(await Promise.all(slow.map((s) => s.result)), [409, 409])
  ok('oneskorená požiadavka nevráti spustenú hru na začiatok')

  await click(mod, /Spustiť čas/)
  await jana.page.getByRole('button', { name: /Možnosť A/ }).and(jana.page.locator(':enabled')).click()
  await click(mod, /Všetci odpovedali, uzamknúť/)
  await click(mod, /Pripísať body/)
  await click(mod, /Ďalšia otázka/)
  for (let n = 2; n <= 5; n++) {
    await see(jana, `Otázka ${n}/5`)
    await see(mod, `Otázka ${n}/5`)
    await click(mod, /Preskočiť otázku/)
  }
  await see(jana, /1\. miesto/)
  await see(mod, 'Páčilo sa? Hrajte ďalej')
  await see(mod, 'Kúpiť plnú hru za 9 €')
  assert.equal(await mod.page.getByRole('button', { name: /Odveta/ }).count(), 0)
  await shot(mod, 't4-koniec')
  ok('po piatich otázkach hra skončí a ponúkne plnú')

  for (const [path, body] of [['rematch'], ['config', { reset: true }], ['config', { totalRounds: 1 }], ['lock-lobby', { locked: true }], ['rounds/config', { index: 0, categoryId: cat }], ['rounds/start', { index: 0 }]]) {
    assert.ok([402, 409].includes((await post(`/${code}/${path}`, body, host)).status), path)
  }
  assert.equal((await gamesOf(host))[0].phase, 'final')
  const again = await Promise.all(Array.from({ length: 6 }, () => post('', { trial: true }, host)))
  assert.ok(again.every((r) => r.status === 402 && r.body.error === 'TRIAL_USED'))
  assert.equal((await gamesOf(host)).length, 1)
  await mod.page.goto(`${BASE}/sk/herd-vote/lobby`)
  await see(mod, 'Skúšobnú hru už máš za sebou')
  await see(mod, 'Kúpiť plnú hru za 9 €')
  await shot(mod, 't5-vyuzite')
  ok('druhá hra zadarmo ani odveta neprejde, obrazovka ponúkne plnú')

  console.log('Po zaplatení')
  await english.page.goto(`${BASE}/en/herd-vote/lobby?payment=success`)
  await see(english, 'Waiting for payment confirmation')
  assert.equal(await english.page.getByRole('button', { name: /free trial/ }).count(), 0)
  await grantFull(buyer)
  await see(english, '+ Create a game')
  assert.equal(await claimsOf(buyer), 0)
  ok('počas čakania na platbu sa skúšobná hra neminie, potom sa plná odomkne sama')

  await grantFull(host)
  await mod.page.goto(`${BASE}/sk/herd-vote/play/${code}`)
  await click(mod, /Odveta/)
  await see(mod, 'V hre: 1 hráč')
  await see(jana, /Si v hre/)
  await click(mod, /Všetci sú tu/)
  await see(mod, 'Vyber kategórie')
  assert.equal((await post(`/${code}/config`, { totalRounds: 20 }, host)).status, 200)
  assert.equal((await post(`/${code}/rounds/config`, { index: 19, categoryId: cat, questions: 12 }, host)).body.questions, 12)
  for (let i = 0; i < 2; i++) assert.equal((await post('', {}, host)).status, 200)
  ok('po kúpe funguje odveta, 20 kôl, dlhšie kolá aj ďalšie hry')

  assert.deepEqual(problems, [], 'chyby v konzole prehliadača')
  console.log('\nSkúšobná hra v poriadku.')
  await finish()
} catch (err) {
  await finish(err)
}
