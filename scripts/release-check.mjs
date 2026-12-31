// Before a release and in CI: the version is the same everywhere Home Assistant, npm and the changelog read it, every link that
// installs the app names this repository and the id Home Assistant gives it, and the integration gets the packages that this
// repository publishes. Run with: npm run release:check
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const read = (file) => readFileSync(file, 'utf8')
const problems = []
const same = (what, got, want) => got === want || problems.push(`${what} is ${got ?? 'missing'}, expected ${want}`)

const { version } = JSON.parse(read('package.json'))
const lock = JSON.parse(read('package-lock.json'))
const config = (key) => read('homescape/config.yaml').match(new RegExp(`^${key}: *"?([^"\\n]+?)"? *$`, 'm'))?.[1]
same('package-lock.json > version', lock.version, version)
same("package-lock.json > packages[''].version", lock.packages[''].version, version)
same('homescape/config.yaml > version', config('version'), version)
const manifest = JSON.parse(read('custom_components/homescape/manifest.json'))
same('custom_components/homescape/manifest.json > version', manifest.version, version)
same('The first entry of homescape/CHANGELOG.md', read('homescape/CHANGELOG.md').match(/^## (\S+)/m)?.[1], version)
// What the app says about a new version, before and after an update
same('The first version in src/news.json', JSON.parse(read('src/news.json'))[0]?.version, version)

const site = read('src/site.ts')
const repo = site.match(/REPO_URL = '([^']+)'/)?.[1] ?? ''
// Home Assistant's Supervisor: the first 8 characters of the SHA-1 of the address of the repository, then the slug of the app
const id = `${createHash('sha1').update(repo.toLowerCase()).digest('hex').slice(0, 8)}_${config('slug')}`
same('src/site.ts > HA_APP', site.match(/HA_APP = '([^']+)'/)?.[1], id)
same('homescape/config.yaml > url', config('url'), repo)
same('custom_components/homescape/manifest.json > issue_tracker', manifest.issue_tracker, `${repo}/issues`)
same('custom_components/homescape/manifest.json > documentation', manifest.documentation, `${repo}/blob/HEAD/docs/home-assistant.md`)

// The integration and the app take the same ready-made files, and the web app knows where the integration serves them
const [owner, name] = repo.split('/').slice(-2)
const packages = `https://${owner}.github.io/${name}/app`
const python = read('custom_components/homescape/const.py')
same('custom_components/homescape/const.py > PACKAGES_URL', python.match(/"HOMESCAPE_PACKAGES", "([^"]+)"/)?.[1], packages)
same('src/site.ts > PACKAGES_URL', site.match(/PACKAGES_URL = '([^']+)'/)?.[1], packages)
same('homescape/Dockerfile > HOMESCAPE_PACKAGES', read('homescape/Dockerfile').match(/HOMESCAPE_PACKAGES="?([^"\s]+)/)?.[1], packages)
const files = python.match(/FILES_URL = "\/([^"]+)"/)?.[1]
if (!files || !read('src/ha/embed.ts').includes(`|${files})`)) problems.push(`src/ha/embed.ts > servedByHomeAssistant does not know /${files}`)

const install = `https://my.home-assistant.io/redirect/supervisor_addon/?addon=${id}&repository_url=${encodeURIComponent(repo)}`
const add = `https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=${encodeURIComponent(repo)}`
const marketplace = `https://my.home-assistant.io/redirect/hacs_repository/?owner=${owner}&repository=${name}&category=integration`
const start = `https://my.home-assistant.io/redirect/config_flow_start/?domain=${manifest.domain}`
for (const file of execFileSync('git', ['ls-files', '*.md', '*.conf', '*.yml', '*.yaml', '*.html'], { encoding: 'utf8' }).trim().split('\n'))
  for (const [link] of read(file).matchAll(/https:\/\/my\.home-assistant\.io\/redirect\/[^\s)"'<>]+/g)) {
    const plain = link.replaceAll('&amp;', '&').replace(/;$/, '')
    if (![install, add, marketplace, start].includes(plain)) problems.push(`${file} links to ${plain}`)
  }

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`Version ${version}, app ${id}, integration ${manifest.domain}: everything fits together`)
