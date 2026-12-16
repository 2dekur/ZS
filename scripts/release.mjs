// One command to ship: `pnpm release` (or `pnpm release --dry` to run every check without publishing).
// Version and notes come from package.json and build/release-notes.md, which must already be committed and pushed.
// Nothing is published unless every check passes; the update feed and the installer checksum are verified after.
import { execSync } from 'child_process'
import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'

const dry = process.argv.includes('--dry')
const run = (cmd) => execSync(cmd, { stdio: 'inherit' })
const out = (cmd) => execSync(cmd, { encoding: 'utf8' }).trim()
const fail = (why) => { console.error(`\nRELEASE STOPPED: ${why}`); process.exit(1) }
const step = (name) => console.log(`\n=== ${name}`)

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const tag = `v${version}`
const repo = out('git remote get-url origin').match(/github\.com[:/](.+?)(\.git)?$/)?.[1] ?? fail('origin is not a GitHub remote')
console.log(`Zsound ${version} -> ${repo}${dry ? ' (dry run: nothing is published)' : ''}`)

step('Preconditions')
if (!fs.readFileSync('build/release-notes.md', 'utf8').trim()) fail('build/release-notes.md is empty')
if (!dry && out('git status --porcelain')) fail('uncommitted changes: commit them first')
if (out('git rev-parse --abbrev-ref HEAD') !== 'main') fail('not on main')
if (!dry) {
  run('git fetch -q origin main')
  if (out('git rev-parse HEAD') !== out('git rev-parse origin/main')) fail('main is not pushed (or behind origin)')
}
let exists = true
try { execSync(`gh release view ${tag} --repo ${repo}`, { stdio: 'ignore' }) } catch { exists = false }
if (exists) fail(`${tag} is already published`)
console.log('ok')

// electron-builder cannot overwrite a running build: the test app is never stopped from here, the user closes it.
const pack = (args) => { try { run(`npx electron-builder ${args}`) } catch { fail('electron-builder failed (is a Zsound from release/ still running? close it)') } }

step('Type checks, unit tests, build')
try {
  run('npx tsc --noEmit -p .')
  run('npx tsc --noEmit -p tsconfig.node.json')
  run('pnpm -s check:algo')
  run('pnpm -s build')
} catch { fail('a check failed (see above)') }
pack('--dir')

step('Smoke test on the built app')
try { run('node scripts/smoke.mjs') } catch { fail('smoke test failed') }

step('Installer')
pack('--win nsis')
const yml = fs.readFileSync('release/latest.yml', 'utf8')
if (!yml.startsWith(`version: ${version}`)) fail(`release/latest.yml is not ${version}`)
const sha = yml.match(/^sha512: (.+)$/m)?.[1] ?? fail('no sha512 in latest.yml')
// GitHub turns spaces into dots; latest.yml already names the dashed file.
const stage = fs.mkdtempSync(path.join(os.tmpdir(), `zsound-${version}-`))
const assets = [
  [`Zsound Setup ${version}.exe`, `Zsound-Setup-${version}.exe`],
  [`Zsound Setup ${version}.exe.blockmap`, `Zsound-Setup-${version}.exe.blockmap`],
  ['latest.yml', 'latest.yml'],
].map(([from, to]) => { fs.copyFileSync(path.join('release', from), path.join(stage, to)); return path.join(stage, to) })
const local = crypto.createHash('sha512').update(fs.readFileSync(assets[0])).digest('base64')
if (local !== sha) fail('installer checksum does not match latest.yml')
console.log(`ok: ${assets.map((a) => path.basename(a)).join(', ')}`)

if (dry) { console.log('\nDRY RUN OK: everything passed, nothing published.'); process.exit(0) }

step(`Publish ${tag}`)
run(`gh release create ${tag} ${assets.map((a) => `"${a}"`).join(' ')} --repo ${repo} --title "Zsound ${version}" --notes-file build/release-notes.md --target main --latest`)

step('Verify what users receive')
const feed = await (await fetch(`https://github.com/${repo}/releases/latest/download/latest.yml`)).text()
if (!feed.startsWith(`version: ${version}`)) fail(`the update feed still says: ${feed.split('\n')[0]}`)
const exe = Buffer.from(await (await fetch(`https://github.com/${repo}/releases/download/${tag}/Zsound-Setup-${version}.exe`)).arrayBuffer())
if (crypto.createHash('sha512').update(exe).digest('base64') !== sha) fail('the published installer differs from the built one')
console.log(`\nRELEASED ${tag}: update feed is ${version}, downloaded installer matches.`)
