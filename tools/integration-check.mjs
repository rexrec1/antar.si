// Adds the integration (custom_components/homescape) to a brand-new Home Assistant the way a person does, looks at what it
// serves, and removes it again. Not part of `npm run check`: it needs a real Home Assistant that nobody has set up yet, with the
// integration in its config/custom_components and HOMESCAPE_PACKAGES pointing at a folder with a package of this version. The
// CI starts one (.github/workflows/ci.yml > integration). It makes a user of its own there, so never point it at your home.
// Run with: HASS_URL=http://127.0.0.1:8123 npm run check:integration
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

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
const command = (type) =>
  new Promise((resolve, reject) => {
    const socket = new WebSocket(`${HASS.replace('http', 'ws')}/api/websocket`)
    socket.onerror = () => reject(new Error('The WebSocket interface does not answer'))
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data)
      if (message.type === 'auth_required') socket.send(JSON.stringify({ type: 'auth', access_token: token }))
      if (message.type === 'auth_ok') socket.send(JSON.stringify({ id: 1, type }))
      if (message.type === 'result') {
        socket.close()
        resolve(message.result)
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
await ask('DELETE', `/api/config/config_entries/entry/${flow.result?.entry_id}`)
check('Removed, it is gone from the sidebar with its files', !(await command('get_panels')).homescape && (await ask('GET', '/homescape_files/')).status === 404)
process.exitCode = failed ? 1 : 0
console.log(failed ? `${failed} checks failed` : 'All checks passed')
