// Before a release and in CI: the version is the same everywhere Home Assistant, npm and the changelog read it, and every link
// that installs the app names this repository and the id Home Assistant gives it. Run with: npm run release:check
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
same('The first entry of homescape/CHANGELOG.md', read('homescape/CHANGELOG.md').match(/^## (\S+)/m)?.[1], version)

const site = read('src/site.ts')
const repo = site.match(/REPO_URL = '([^']+)'/)?.[1] ?? ''
// Home Assistant's Supervisor: the first 8 characters of the SHA-1 of the address of the repository, then the slug of the app
const id = `${createHash('sha1').update(repo.toLowerCase()).digest('hex').slice(0, 8)}_${config('slug')}`
same('src/site.ts > HA_APP', site.match(/HA_APP = '([^']+)'/)?.[1], id)
same('homescape/config.yaml > url', config('url'), repo)

const install = `https://my.home-assistant.io/redirect/supervisor_addon/?addon=${id}&repository_url=${encodeURIComponent(repo)}`
const add = `https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=${encodeURIComponent(repo)}`
for (const file of execFileSync('git', ['ls-files', '*.md', '*.conf', '*.yml', '*.yaml', '*.html'], { encoding: 'utf8' }).trim().split('\n'))
  for (const [link] of read(file).matchAll(/https:\/\/my\.home-assistant\.io\/redirect\/[^\s)"'<>]+/g)) {
    const plain = link.replaceAll('&amp;', '&').replace(/;$/, '')
    if (plain !== install && plain !== add) problems.push(`${file} links to ${plain}`)
  }

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`Version ${version}, app ${id}: everything fits together`)
