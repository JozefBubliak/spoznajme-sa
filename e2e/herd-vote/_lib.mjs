// Spoločné pomôcky skúšok. Bežia LEN proti lokálnej databáze.
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createClient } from '@supabase/supabase-js'

export const BASE = process.env.HV_BASE ?? 'http://localhost:3100'
const SHOTS = process.env.HV_SHOTS
const env = Object.fromEntries(
  readFileSync('.env.local', 'utf8').split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
)
const DB_URL = env.NEXT_PUBLIC_SUPABASE_URL
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(DB_URL) || !/^http:\/\/localhost:/.test(BASE)) {
  throw new Error('Táto skúška smie bežať len proti lokálnemu Supabase a lokálnemu webu.')
}
const noSession = { auth: { persistSession: false } }
export const db = createClient(DB_URL, env.SUPABASE_SERVICE_ROLE_KEY, noSession)
export const anon = createClient(DB_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, noSession)

let step = ''
export const ok = (text) => { step = text; console.log(`  ✓ ${text}`) }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function user(name) {
  const c = createClient(DB_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, noSession)
  const { data, error } = await c.auth.signUp({ email: `${name}-${Date.now()}@example.test`, password: crypto.randomUUID() })
  if (error) throw error
  return data.session
}
export const post = async (path, body, session, headers = {}) => {
  const r = await fetch(`${BASE}/api/games${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}), ...headers },
    body: JSON.stringify(body ?? {}),
  })
  return { status: r.status, body: await r.json().catch(() => null) }
}

export const browser = await chromium.launch({ channel: process.env.HV_CHANNEL ?? 'chrome', headless: true })
export const problems = []
export async function open(label, options, session) {
  const context = await browser.newContext({ locale: 'sk-SK', ...options })
  if (session) await context.addInitScript((s) => localStorage.setItem('cards-auth', s), JSON.stringify(session))
  const page = await context.newPage()
  const calls = []
  page.on('request', (r) => { if (r.url().includes('/api/')) calls.push(`${r.method()} ${new URL(r.url()).pathname.split('/').slice(4).join('/')}`) })
  page.on('pageerror', (e) => problems.push(`${label}: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) problems.push(`${label}: ${m.text()}`) })
  page.on('dialog', (d) => d.accept())
  page.setDefaultTimeout(12_000)
  return { context, page, calls, label }
}
export const phone = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }
export const shot = async (who, name) => {
  const wide = await who.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  assert.ok(wide <= 0, `${who.label} / ${name}: stránka preteká do strany o ${wide}px`)
  if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await who.page.screenshot({ path: `${SHOTS}/${name}.png` }) }
}
export const see = (who, text) => who.page.getByText(text).filter({ visible: true }).first().waitFor()
export const click = (who, name) => who.page.getByRole('button', { name }).filter({ visible: true }).first().click()

/** Zaplatená plná hra (to, čo po platbe zapíše Stripe webhook). */
export async function grantFull(session) {
  const { error } = await db.from('user_entitlements').insert({ user_id: session.user.id, product_slug: 'herd-vote' })
  if (error) throw error
}
export const clientOf = (session) =>
  createClient(DB_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { ...noSession, global: { headers: { Authorization: `Bearer ${session.access_token}` } } })

export async function finish(err) {
  if (err) {
    console.error(`\n✗ Zlyhalo po kroku: ${step}`)
    if (problems.length) console.error('Konzola:', problems.slice(0, 5))
    let i = 0
    for (const c of browser.contexts()) for (const p of c.pages()) {
      console.error(`— obrazovka ${++i}: ${(await p.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300)}`)
    }
    console.error(err)
    process.exitCode = 1
  }
  await browser.close()
}
