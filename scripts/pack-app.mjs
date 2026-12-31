// Packs the production build (dist/) for the Home Assistant app: app/homescape-<version>.tar.gz and app/homescape.tar.gz in
// the folder of the demo page (dist-site/), which GitHub Pages publishes (.github/workflows/pages.yml). An installation takes
// the package instead of building the app on the user's Home Assistant (homescape/get-files.sh). app/version.json tells the
// installations which version is the newest one (custom_components/homescape/updates.py, src/ha/appUpdate.ts), and
// app/news/<language>.json what is new in it (src/news.json), so that an app can say so before it is updated.
// Run with: npm run build:pages
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'

/** The oldest integration this app works with. Raise it only when the app needs something new in custom_components/homescape: whoever has an older one is then sent to the Marketplace */
const INTEGRATION = '0.9.0'

for (const [folder, command] of [['dist', 'npm run build'], ['dist-site', 'npm run build:site']])
  if (!existsSync(`${folder}/index.html`)) {
    console.error(`${folder}/index.html is missing: run ${command} first`)
    process.exit(1)
  }
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
rmSync('dist-site/app', { recursive: true, force: true })
mkdirSync('dist-site/app', { recursive: true })
writeFileSync('dist/version.txt', `${version}\n`)
const file = `dist-site/app/homescape-${version}.tar.gz`
execFileSync('tar', ['-czf', file, '-C', 'dist', '.'], { stdio: 'inherit' })
copyFileSync(file, 'dist-site/app/homescape.tar.gz')
writeFileSync('dist-site/app/version.json', `${JSON.stringify({ version, size: statSync(file).size, integration: INTEGRATION })}\n`)
const news = JSON.parse(readFileSync('src/news.json', 'utf8'))
mkdirSync('dist-site/app/news')
const publish = (lang, say) => writeFileSync(`dist-site/app/news/${lang}.json`, `${JSON.stringify(news.map((n) => ({ version: n.version, news: n.news.map((texts) => texts.map(say)) })))}\n`)
publish('en', (text) => text)
for (const file of readdirSync('src/i18n/locales')) {
  const dictionary = JSON.parse(readFileSync(`src/i18n/locales/${file}`, 'utf8'))
  publish(file.replace('.json', ''), (text) => dictionary[text] ?? text)
}
console.log(`Packed dist/ as ${file} (${(statSync(file).size / 1e6).toFixed(1)} MB)`)
