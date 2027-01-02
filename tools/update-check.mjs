// Updates of the app from the app itself (user request, December 2026: "it should notice by itself that there is an update and say
// so; the update can be put off or skipped until the next one; and it can be looked for by hand"; ui/updateState.ts), and what is
// new in them ("see whether an update says what is new in it"; ui/WhatsNew.tsx, src/news.json). The fake live home
// (dev/fakeLive.ts) plays the integration (custom_components/homescape/updates.py). Nothing real is asked or updated.
// The integration itself: npm run check:integration. Run with the dev server open: `npm run check:update`
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { openSettings } from './settings.mjs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'

let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const errors = []
const { version: VERSION } = JSON.parse(readFileSync('package.json', 'utf8'))
/** What the app itself says about its versions */
const OWN = JSON.parse(readFileSync('src/news.json', 'utf8'))
/** What the page asked the project's own address for */
let asked = []
/** What is published there about the versions, by language */
const NEWS = {
  en: ['99.2.0', '99.1.0', '99.0.0', '98.0.0'].map((v) => ({ version: v, news: [[`Title of ${v}`, `What ${v} brings.`], ['Second title', 'And one more thing.']] })),
  sl: [{ version: '99.1.0', news: [['Voda kot prava', 'V bazenu vidite dno in stopnice, vodnjak brizga prave curke, v dežju pa vsaka kapljica pusti kolobar.'], ['Novi akvariji', 'Z rastlinami, lesom, svetlobo na pesku in ribami, ki plavajo.'], ['Aplikacija pove, kaj je novega', 'Pred posodobitvijo in po njej.']] }],
}
/** news: 'down' the project's page cannot be reached, 'silent' it does not answer */
const device = async ({ width = 1280, height = 800, lang = 'en', quality = 'lite', news, ...home } = {}) => {
  const ctx = await b.newContext({ viewport: { width, height }, locale: lang })
  await ctx.route('https://rexrec1.github.io/**', (route) => {
    const url = route.request().url()
    asked.push(url)
    const headers = { 'access-control-allow-origin': '*' }
    const told = /\/app\/news\/(\w+)\.json/.exec(url)?.[1]
    if (!told) return route.fulfill({ json: { version: '99.1.0', size: 18_600_000 }, headers })
    if (news === 'silent') return undefined
    if (news === 'down') return route.abort()
    return NEWS[told] ? route.fulfill({ json: NEWS[told], headers }) : route.fulfill({ status: 404, headers, body: '' })
  })
  await ctx.addInitScript(([lang, quality]) => {
    localStorage.setItem('homescape-lang', lang)
    localStorage.setItem('homescape-quality', quality)
    localStorage.setItem('homescape-hint-controls', '1')
    new MutationObserver(() => {
      const text = document.querySelector('[data-toast]')?.textContent
      if (text) window.__lastNotice = text
    }).observe(document, { childList: true, subtree: true, characterData: true })
  }, [lang, quality])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(BASE)
  await begin(p, home)
  return p
}
/** Connects a loaded page to the fake live home, with an integration that says what `server` says */
const begin = async (p, { way = 'integration', server = {}, kept = {} } = {}) => {
  await p.waitForSelector('body[data-ready="1"]')
  await p.evaluate(
    async ([way, server, kept]) => {
      const h = window.__homescape
      for (const [key, value] of Object.entries(kept)) await h.fakeRemote(value, key)
      const srv = (window.__server = { version: '99.0.0', latest: '99.0.0', size: 18_600_000, checked: new Date().toISOString(), error: null, progress: null, blocked: null, ...server })
      await h.fakeHome({
        answers: {
          'homescape/update': () => ({ ...srv }),
          'homescape/update/check': () => Object.assign(srv, { checked: new Date().toISOString() }, window.__found) && { ...srv },
          'homescape/update/install': () => Object.assign(srv, { progress: 0, error: null }) && { ...srv },
        },
      })
      h.updates(way)
      await h.fakeLive()
    },
    [way, server, kept],
  )
  await p.waitForTimeout(500)
}
/** A busy computer draws the page slowly: waits for what should be there instead of a fixed time */
const until = async (p, fn, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await p.waitForTimeout(100)) {
    const got = await fn()
    if (got) return got
  }
  return null
}
const shown = (p) => p.isVisible('#update-notice')
const text = (p, where = '#update-notice') => p.innerText(where).catch(() => '')
const server = (p, patch) => p.evaluate((patch) => Object.assign(window.__server, patch), patch)
const again = (p) => p.evaluate(() => window.__homescape.updates()).then(() => p.waitForTimeout(150))
const sent = (p) => p.evaluate(async () => (await window.__homescape.fakeHome()).map((m) => m.type).filter((type) => type.startsWith('homescape/update')))
/** What the user decided, in Home Assistant's user data; with a value as if it came from another device */
const choice = (p, put) => p.evaluate((put) => window.__homescape.fakeRemote(put, 'homescape-update'), put)
/** The row of the settings that speaks about updates */
const row = async (p) => (await openSettings(p, 'home'), p.locator('#settings-update').locator('xpath=ancestor::div[contains(@class,"py-3.5")][1]').innerText())

// --- Nothing new, then a new version ---
const A = await device()
ok(!(await shown(A)) && (await sent(A)).includes('homescape/update'), 'The page asks the integration by itself; without a newer version it says nothing')
ok(/newest version/.test(await row(A)), 'The settings say that this is the newest version, and when somebody looked')
await A.click('#settings-close')
await server(A, { latest: '99.1.0' })
await again(A)
await until(A, () => shown(A))
let said = await text(A)
ok(/99\.1\.0 is available/.test(said) && /You have version 99\.0\.0/.test(said) && /19 MB/.test(said), 'A newer version: the notice names it, the one in use and the size of the download')
// (the height without the scale of the animation it comes with)
const small = await A.$$eval('#update-notice button', (list) => list.filter((x) => x.offsetHeight < 44).length)
ok((await A.locator('#update-notice button').count()) === 3 && small === 0, 'Update, remind me tomorrow, skip this version: three buttons for a finger')
ok(/What's new\s+Title of 99\.1\.0\s+What 99\.1\.0 brings\./.test(said) && !/Title of 99\.[02]/.test(said) && asked.filter((u) => u.includes('/app/news/en.json')).length === 1, 'It says what is new in that version, and only in that one')
/** A short message (here: the plan could not be stored) while the notice is up: where the two stand */
const message = async (p) => {
  await p.evaluate(() => window.dispatchEvent(new Event('homescape:storage-failed')))
  return until(p, () => p.evaluate(() => {
    const [t, n] = ['[data-toast]', '#update-notice'].map((sel) => document.querySelector(sel)?.getBoundingClientRect())
    return t && n ? { free: t.top >= n.bottom || t.bottom <= n.top, seen: t.top >= 0 && t.bottom <= innerHeight, at: [t.top, t.bottom, n.top, n.bottom].map(Math.round) } : null
  }))
}
let apart = await message(A)
ok(apart?.free && apart.seen, `A short message does not cover it (${apart?.at})`)
await A.evaluate(() => window.__homescape.setMode('edit'))
const editing = await shown(A)
await A.evaluate(() => window.__homescape.setMode('view'))
ok(!editing && (await shown(A)), 'It keeps out of the way while the home is edited, and is there again afterwards')
await A.evaluate(() => window.__homescape.fakeStatus('lost'))
const lost = await until(A, async () => !(await shown(A)))
await A.evaluate(() => window.__homescape.fakeStatus('ready'))
ok(lost && (await until(A, () => shown(A))), 'And while the connection to Home Assistant is lost')

// --- Put off for a day ---
await A.click('#update-later')
let kept = await choice(A)
ok(!(await shown(A)) && Math.abs(kept.later - Date.now() - 86_400_000) < 60_000, 'Remind me tomorrow: gone, for a day, for this user on every device')
await again(A)
ok(!(await shown(A)), 'It stays quiet when the page asks again')
await choice(A, { skip: null, later: Date.now() - 1000 })
ok(await until(A, () => shown(A)), 'A day later it is there again')

// --- Skipped until the next one ---
await A.click('#update-skip')
await again(A)
kept = await choice(A)
ok(!(await shown(A)) && kept.skip === '99.1.0' && /You will hear about the next one/.test(await A.evaluate(() => window.__lastNotice ?? '')), 'Skip this version: gone, and it says that the next one will be told')
said = await row(A)
ok(/99\.1\.0 is available/.test(said) && /You skipped this version/.test(said) && (await A.isVisible('#settings-update-install')), 'The settings still offer the skipped version')
await A.click('#settings-close')
await server(A, { latest: '99.2.0' })
await again(A)
ok(await until(A, async () => /99\.2\.0 is available/.test(await text(A))), 'The next version is told again')
await choice(A, { skip: '99.2.0', later: 0 })
ok(await until(A, async () => !(await shown(A))), 'Skipped on another device: it goes away here too')

// --- By hand ---
await openSettings(A, 'home')
await A.evaluate(() => (window.__found = { latest: '99.3.0' }))
await A.click('#settings-update-check')
ok((await until(A, async () => /99\.3\.0 is available/.test(await row(A)))) && (await sent(A)).includes('homescape/update/check'), 'Check for updates asks right away and shows what it found')
await A.evaluate(() => (window.__found = { error: 'Cannot connect to host rexrec1.github.io' }))
await A.click('#settings-update-check')
ok(await until(A, async () => /could not be looked up: Cannot connect/.test(await row(A))), 'Without internet it says why')
await A.evaluate(() => (window.__found = { error: null }))
await A.click('#settings-update-check')
await until(A, async () => !/could not be looked up/.test(await row(A)))
await A.click('#settings-close')

// --- Installing: it fails first, then it works ---
await A.click('#update-install')
await until(A, async () => (await sent(A)).includes('homescape/update/install'))
await server(A, { progress: 0.42 })
const bar = await until(A, async () => (await A.locator('#update-notice [role=progressbar][aria-valuenow="42"]').count()) && '42')
ok((await sent(A)).includes('homescape/update/install') && bar === '42' && !(await A.isVisible('#update-later')), `Update starts the download and shows how far it is (${bar} %)`)
await A.screenshot({ path: 'shots/update-progress.png' })
await server(A, { progress: null, error: 'No space left on device' })
await until(A, async () => /did not work/.test(await text(A)))
said = await text(A)
ok(/did not work: No space left on device/.test(said) && /Try again/.test(said) && /99\.0\.0/.test(said), 'A download that breaks off says why, the version in use stays, and it can be tried again')
const before = (await sent(A)).length
await A.evaluate(() => (window.__old = true))
await A.click('#update-install')
await until(A, async () => (await sent(A)).length > before)
await server(A, { version: '99.3.0', progress: null })
const loaded = await A.waitForFunction(() => !window.__old && document.body?.dataset.ready === '1', null, { timeout: 30_000 }).then(() => true, () => false)
ok(loaded, 'When the new version is there the page loads itself again')

// --- What is new, after the update ---
const news = (p) => p.isVisible('#whats-new')
const told = (p) => p.$$eval('#whats-new [data-news]', (list) => list.map((x) => x.dataset.news))
// As an older version left it: the press on Update, and the last news that were read here
await A.evaluate((v) => (sessionStorage.setItem('homescape-updated-from', v), localStorage.setItem('homescape-news-read', v)), OWN[2].version)
await A.reload()
await begin(A)
await until(A, () => news(A))
said = await text(A, '#whats-new')
ok(said.includes(`was updated to version ${VERSION}`) && (await told(A)).join() === `${OWN[0].version},${OWN[1].version}` && said.includes(OWN[0].news[0][0]), `After it the page says which version it is now and what is new in all versions since the last one (${(await told(A)).join(', ')})`)
await A.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
await A.waitForTimeout(200)
const stays = await news(A)
await A.screenshot({ path: 'shots/whats-new.png' })
await A.click('#whats-new-close')
ok(stays && !(await news(A)) && (await choice(A)).read === VERSION, 'It stays until somebody has read it, also when a tablet goes home by itself; then the other devices know it too')
await A.reload()
await begin(A)
await A.waitForTimeout(800)
ok(!(await news(A)), 'Once is enough')
await openSettings(A, 'home')
await A.click('#settings-news')
ok((await told(A)).join() === OWN.map((n) => n.version).join() && !/was updated/.test(await text(A, '#whats-new')), 'The settings show it again, with the versions before')
await A.keyboard.press('Escape')
ok(!(await news(A)) && (await A.isVisible('#settings')), 'Esc closes that window, not the settings below it')
await A.context().close()

// Read on another device; never told anything, with and without a home in Home Assistant
const plan = { v: 1, schema: 10, updatedAt: Date.now() - 86_400_000, device: 'other', homeId: 'h', homes: [{ id: 'h', name: 'Home', layout: { version: 1, name: 'Home', levels: [{ id: 'l', name: '', elevation: 0, rooms: [{ id: 'r', name: 'Room', areaId: null, type: 'room', x: 0, z: 0, w: 5, d: 4, floor: 'oak' }], items: [] }] } }] }
const told2 = []
for (const kept of [{ 'homescape-update': { read: VERSION } }, { 'homescape-update': { read: OWN[1].version } }, { 'homescape-plan': plan }, {}]) {
  const p = await device({ kept })
  await p.waitForTimeout(600)
  told2.push((await told(p)).join('+') || '-')
  if (told2.length === 4) told2.push((await choice(p))?.read)
  await p.context().close()
}
ok(told2.join() === `-,${VERSION},${VERSION},-,${VERSION}`, `Not told: who read it on another device and who is new here; told: who last read about an older version, and who has a home but was never told (${told2.join(', ')})`)

// --- What is new: several versions at once, no answer from the project's page ---
const S = await device({ server: { version: '98.0.0', latest: '99.1.0' } })
await until(S, () => shown(S))
const both = await S.$$eval('#update-news [data-news]', (list) => list.map((x) => `${x.dataset.news}:${x.querySelector('h3')?.textContent}`))
ok(both.join() === '99.1.0:Version 99.1.0,99.0.0:Version 99.0.0', `Two versions at once: what is new in each of them (${both.join(', ')})`)
await S.context().close()
for (const [news, most] of [['down', 4000], ['silent', 9000]]) {
  const p = await device({ news, server: { latest: '99.1.0' } })
  const there = await until(p, () => shown(p), most)
  ok(there && !(await p.isVisible('#update-news')) && (await p.isVisible('#update-install')), news === 'down' ? "The project's page cannot be reached: the notice comes without the news" : 'It does not answer: the notice does not wait for it for long')
  await p.context().close()
}

// --- Who may, and what stands in the way ---
const B = await device({ server: { latest: '99.1.0', blocked: 'user' } })
said = await row(B)
ok(!(await shown(B)) && /Only an administrator/.test(said) && !(await B.isVisible('#settings-update-install')), 'Someone who is no administrator is not told; the settings say who can install it')
await B.click('#settings-close')
await server(B, { blocked: 'integration' })
await again(B)
said = await text(B)
ok(/in the Marketplace/.test(said) && !(await B.isVisible('#update-install')) && (await B.isVisible('#update-skip')), 'A version that needs a newer integration sends to the Marketplace')
await B.evaluate(() => window.__homescape.updates(null))
await openSettings(B, 'home')
ok(!(await B.isVisible('#settings-update')), 'A page that does not come from Home Assistant does not speak about updates')
await B.context().close()

// --- Installed as an app of Home Assistant OS, or as files ---
asked = []
const C = await device({ way: 'other', server: { latest: '99.1.0' } })
await again(C).catch(() => {})
const alone = asked.length
said = await row(C)
await C.click('#settings-update-check')
await until(C, async () => /is available/.test(await row(C)))
const found = await row(C)
ok((await until(C, () => C.isVisible('#settings-update-news'))) && /Title of 99\.1\.0/.test(await text(C, '#settings-update-news')), 'The settings say what is new as well')
ok(alone === 0 && /Asks the page of the project/.test(said) && asked[0].endsWith('/app/version.json') && asked.slice(1).every((u) => u.includes('/app/news/')) && /99\.1\.0 is available/.test(found) && /the way you installed it/.test(found) && !(await C.isVisible('#settings-update-install')), 'Installed in another way the page asks only by hand, and says how to update')
await C.context().close()

// --- A phone, another language ---
const D = await device({ width: 390, height: 844, lang: 'sl', quality: 'standard', server: { latest: '99.1.0' } })
await until(D, () => shown(D))
said = await text(D)
const box = await D.locator('#update-notice').boundingBox()
const wide = await D.$$eval('#update-notice button', (list) => list.filter((x) => x.scrollWidth > x.clientWidth + 1).length)
ok(/Voda kot prava/.test(said) && box.y + box.height <= 844, 'What is new, in Slovenian')
ok(/Na voljo je različica 99\.1\.0/.test(said) && /Preskoči to različico/.test(said) && box.x >= 0 && box.x + box.width <= 390 && wide === 0, 'On a phone, in Slovenian: everything fits')
await D.screenshot({ path: 'shots/update-phone.png' })
apart = await message(D)
ok(apart?.free && apart.seen, `Nor does it on a phone, where it takes three lines (${apart?.at})`)
await D.setViewportSize({ width: 844, height: 390 })
await D.waitForTimeout(500)
const low = await D.$$eval('#update-notice button', (list) => list.every((x) => x.getBoundingClientRect().bottom <= innerHeight - 8))
ok(low, 'On a phone on its side the news scroll, the buttons stay in the picture')
await D.screenshot({ path: 'shots/update-phone-side.png' })
await D.setViewportSize({ width: 1280, height: 800 })
await D.waitForTimeout(700)
await D.screenshot({ path: 'shots/update-notice.png' })
await openSettings(D, 'home')
await D.locator('#settings-update').scrollIntoViewIfNeeded()
await D.waitForTimeout(300)
await D.screenshot({ path: 'shots/update-settings.png' })
await D.context().close()

// --- A PIN ---
const E = await device()
const type = async (pin) => {
  for (const d of pin) await E.click(`[data-pin-keys] button[aria-label="${d}"]`)
}
await openSettings(E, 'tablet')
await E.click('#pin-set')
await type('1234')
await type('1234')
await until(E, () => E.evaluate(() => localStorage.getItem('homescape-pin')))
await E.reload()
await begin(E, { server: { latest: '99.1.0' } })
await until(E, () => shown(E))
await E.click('#update-install')
const locked = (await until(E, () => E.isVisible('#pin-pad'))) && !(await sent(E)).includes('homescape/update/install')
await type('1234')
ok(locked && (await until(E, async () => (await sent(E)).includes('homescape/update/install'))), 'With a PIN on the tablet, installing asks for it first')
await E.context().close()

ok(errors.length === 0, `No page errors (${errors.slice(0, 3).join(' | ') || 'clean'})`)
await b.close()
console.log(failures ? `\n${failures} check(s) failed` : '\nAll update checks passed')
process.exit(failures ? 1 : 0)
