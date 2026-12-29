// Adds the integration (custom_components/homescape) to a brand-new Home Assistant the way a person does, looks at what it
// serves, and removes it again. Not part of `npm run check`: it needs a real Home Assistant that nobody has set up yet, with the
// integration in its config/custom_components and HOMESCAPE_PACKAGES pointing at a folder with a package of this version. The
// CI starts one (.github/workflows/ci.yml > integration). It makes users of its own there, so never point it at your home.
// Run with: HASS_URL=http://127.0.0.1:8123 npm run check:integration
// With PACKAGES (that folder on this computer) it publishes a newer version there and updates the app while Home Assistant runs.
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const HASS = (process.env.HASS_URL ?? 'http://127.0.0.1:8123').replace(/\/$/, '')
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let failed = 0
const check = (what, ok, got) => {
  if (!ok) failed++
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}${ok ? '' : `: ${JSON.stringify(got)}`}`)
}

let token = null
async function ask(method, path, body, form) {
  const response = await fetch(HASS + path, {
    method,
    redirect: 'manual',
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && !form && { 'content-type': 'application/json' }) },
    body: form ? new URLSearchParams(body) : body && JSON.stringify(body),
  })
  const text = await response.text()
  let data = text
  try {
    data = JSON.parse(text)
  } catch {
    // Files of the app are not JSON
  }
  return { status: response.status, type: response.headers.get('content-type') ?? '', to: response.headers.get('location'), cache: response.headers.get('cache-control') ?? '', data }
}

/** The answer to one command of the WebSocket interface */
const command = (type, access = token, more = {}) =>
  new Promise((resolve, reject) => {
    const socket = new WebSocket(`${HASS.replace('http', 'ws')}/api/websocket`)
    socket.onerror = () => reject(new Error('The WebSocket interface does not answer'))
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data)
      if (message.type === 'auth_required') socket.send(JSON.stringify({ type: 'auth', access_token: access }))
      if (message.type === 'auth_ok') socket.send(JSON.stringify({ id: 1, type, ...more }))
      if (message.type === 'result') {
        socket.close()
        resolve(message.success ? message.result : { error: message.error.code })
      }
    }
  })

// A new container needs a minute or two for its first start
for (let i = 0; i < 100; i++) {
  if ((await ask('GET', '/api/onboarding').catch(() => null))?.status === 200) break
  await wait(3000)
}
const user = await ask('POST', '/api/onboarding/users', { client_id: `${HASS}/`, name: 'Test', username: 'test', password: randomUUID(), language: 'en' })
if (!user.data.auth_code) {
  console.error(`${HASS} is no brand-new Home Assistant: ${user.status} ${JSON.stringify(user.data)}`)
  process.exit(1)
}
token = (await ask('POST', '/auth/token', { grant_type: 'authorization_code', code: user.data.auth_code, client_id: `${HASS}/` }, true)).data.access_token

const FLOW = '/api/config/config_entries/flow'
let { data: flow } = await ask('POST', FLOW, { handler: 'homescape' })
check('Home Assistant offers to add it', flow.type === 'form' && flow.step_id === 'user', flow)
const id = flow.flow_id
flow = (await ask('POST', `${FLOW}/${id}`, {})).data
check('One press starts the download', ['progress', 'create_entry'].includes(flow.type), flow)
for (let i = 0; i < 60 && flow.type === 'progress'; i++) {
  await wait(1000)
  flow = (await ask('GET', `${FLOW}/${id}`)).data
}
check('The files are there, it is added', flow.type === 'create_entry' && flow.title === 'Moj dom 3D', flow)

const panel = (await command('get_panels')).homescape
check('It stands in the sidebar, for everybody', panel?.title === 'Moj dom 3D' && panel.require_admin === false, panel)

// The browser asks for the files without a login: the app signs in by itself
const session = token
token = null
const page = await ask('GET', '/homescape_files/')
check('The page of the app', page.status === 200 && page.type.startsWith('text/html') && page.cache === 'no-cache', page)
const script = /<script[^>]*\ssrc="\.\/(assets\/[^"]+)"/.exec(page.data)?.[1]
const code = await ask('GET', `/homescape_files/${script}`)
check('Its script, which browsers may keep', code.status === 200 && code.type.includes('javascript') && code.cache.includes('immutable'), [script, code.status, code.type, code.cache])
const served = await ask('GET', '/homescape_files/version.txt')
check(`Version ${version}`, String(served.data).trim() === version, served)
const element = await ask('GET', '/homescape_files/panel.js')
check('The page around it', element.status === 200 && element.data.includes("customElements.define('homescape-panel'"), element.status)
const short = await ask('GET', '/homescape_files')
check('The address without the slash leads there', short.status === 302 && short.to === '/homescape_files/', short)
const others = await Promise.all(['..%2fconfiguration.yaml', 'manifest.json', 'assets/', '%2e%2e/.storage/auth'].map((path) => ask('GET', `/homescape_files/${path}`)))
check('Nothing else is handed out', others.every((answer) => answer.status === 404 || answer.status === 400), others.map((answer) => answer.status))

token = session
const PACKAGES = process.env.PACKAGES
if (PACKAGES) {
  // The app asks for a newer version of itself (src/ha/appUpdate.ts, custom_components/homescape/updates.py)
  const now = await command('homescape/update')
  check('It knows the newest version, and that this is it', now?.version === version && now.latest === version && now.checked && !now.error && !now.blocked, now)

  const publish = (file) => writeFileSync(join(PACKAGES, 'version.json'), JSON.stringify(file))
  const pack = (name, inside) => {
    const files = mkdtempSync(join(tmpdir(), 'homescape-newer-'))
    execFileSync('tar', ['-xzf', join(PACKAGES, `homescape-${version}.tar.gz`), '-C', files])
    writeFileSync(join(files, 'version.txt'), `${inside}\n`)
    execFileSync('tar', ['-czf', join(PACKAGES, `homescape-${name}.tar.gz`), '-C', files, '.'])
  }
  const [next, later] = [`${version}.1`, `${version}.2`]
  pack(next, next)
  publish({ version: next, size: 1234, integration: version })
  check('Asked again it does not look every time', (await command('homescape/update')).latest === version)
  const found = await command('homescape/update/check')
  check('Asked by hand it looks right away and finds the newer version', found.latest === next && found.size === 1234 && found.version === version, found)

  // Somebody who is no administrator may see it, but not install it
  const other = await command('config/auth/create', session, { name: 'Guest', group_ids: ['system-users'], local_only: false })
  const password = randomUUID()
  await command('config/auth_provider/homeassistant/create', session, { user_id: other.user.id, username: 'guest', password })
  const login = (await ask('POST', '/auth/login_flow', { client_id: `${HASS}/`, handler: ['homeassistant', null], redirect_uri: `${HASS}/` })).data
  const code = (await ask('POST', `/auth/login_flow/${login.flow_id}`, { client_id: `${HASS}/`, username: 'guest', password })).data.result
  const guest = (await ask('POST', '/auth/token', { grant_type: 'authorization_code', code, client_id: `${HASS}/` }, true)).data.access_token
  const refused = await command('homescape/update/install', guest)
  check('Only an administrator can install it', (await command('homescape/update', guest)).blocked === 'user' && refused.error === 'unauthorized', refused)

  const updated = async () => {
    let state = await command('homescape/update/install')
    for (let i = 0; i < 60 && state.progress != null; i++) {
      await wait(500)
      state = await command('homescape/update')
    }
    return state
  }
  const files = async () => String((await ask('GET', '/homescape_files/version.txt')).data).trim()
  const done = await updated()
  check('One press brings it in, without a restart', done.version === next && !done.error && (await files()) === next, done)
  check('An open page still gets the files of the version before', (await ask('GET', `/homescape_files/${script}`)).status === 200)

  // Neither a package that is missing nor one that is something else takes the place of the version in use
  publish({ version: later, integration: version })
  await command('homescape/update/check')
  const missing = await updated()
  pack(later, version)
  const wrong = await updated()
  check('A missing or wrong package changes nothing, and it says why', [missing, wrong].every((state) => state.version === next && state.error) && (await files()) === next, [missing, wrong])
  publish({ version: '../../secrets' })
  const odd = await command('homescape/update/check')
  check('A number that is none is not taken', odd.latest === later && odd.error, odd)
  publish({ version: '999.0.0', integration: '998.0.0' })
  const needs = await command('homescape/update/check')
  check('An app that needs a newer integration is not brought in', needs.blocked === 'integration' && (await command('homescape/update', guest)).blocked === 'user' && (await command('homescape/update/install')).error === 'not_supported', needs)
  const cache = process.env.CONFIG && join(process.env.CONFIG, '.cache/homescape')
  if (cache) check('Only this version and the one before are kept', existsSync(join(cache, next)) && !existsSync(join(cache, later)), cache)
}
await ask('DELETE', `/api/config/config_entries/entry/${flow.result?.entry_id}`)
check('Removed, it is gone from the sidebar with its files', !(await command('get_panels')).homescape && (await ask('GET', '/homescape_files/')).status === 404)
if (PACKAGES) check('And nothing answers questions about updates any more', (await command('homescape/update')).error === 'not_found')
process.exitCode = failed ? 1 : 0
console.log(failed ? `${failed} checks failed` : 'All checks passed')
