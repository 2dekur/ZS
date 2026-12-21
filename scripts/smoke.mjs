// Release check on the built app: `pnpm smoke` (after `electron-builder --dir`). Starts release/win-unpacked in a
// fresh throwaway profile, then plays a stream and a lossless file, follows synced lyrics, walks every page, and fails
// on any JavaScript error. Only the process it starts is stopped; the installed Zsound and your profile are never used.
import { spawn, execFileSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'

const exe = path.resolve(process.argv[2] ?? 'release/win-unpacked/Zsound.exe')
const port = 9336
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zsound-smoke-'))
const profile = path.join(root, 'profile')
const music = path.join(root, 'music')
fs.mkdirSync(profile)
fs.mkdirSync(music)

// A 24-bit / 96 kHz WAV (lossless, Hi-Res) in a folder the profile already knows.
{
  const sr = 96000, ch = 2, n = sr * 8, data = Buffer.alloc(n * ch * 3)
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) data.writeIntLE(Math.round(Math.sin((2 * Math.PI * 440 * i) / sr) * 0.3 * 8388607), (i * ch + c) * 3, 3)
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20); h.writeUInt16LE(ch, 22); h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * ch * 3, 28); h.writeUInt16LE(ch * 3, 32)
  h.writeUInt16LE(24, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40)
  fs.writeFileSync(path.join(music, 'Smoke Test - HiRes Tone.wav'), Buffer.concat([h, data]))
  fs.writeFileSync(path.join(profile, 'local.json'), JSON.stringify({ folders: [music], tracks: {} }))
}

const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const t0 = performance.now()
// ZSOUND_SMOKE=1 turns on the app's test-only network switch (check 5); --inspect is closed by the fuses.
// A window covered by another one is not drawn: its rows read as empty and the lyrics don't scroll. Draw it anyway.
const child = spawn(exe, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion', '--mute-audio'], { stdio: 'ignore', env: { ...process.env, ZSOUND_SMOKE: '1' } })
let ws
try {
  let page
  for (let i = 0; i < 300 && !page; i++) {
    try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page' && !t.url.includes('#mini')) } catch { /* not up yet */ }
    if (!page) await sleep(50)
  }
  if (!page) throw new Error('the app did not start')
  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  let id = 0
  const pending = new Map()
  const errors = []
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id) }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails?.exception?.description?.split('\n')[0] ?? 'exception')
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200))
  }
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  // Every step has a time limit: a step that never answers fails the run instead of hanging it forever.
  const ev = async (expr, limitMs = 90_000) => {
    const r = await Promise.race([
      send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true }),
      new Promise((_, no) => setTimeout(() => no(new Error(`a step took more than ${limitMs / 1000} s`)), limitMs)),
    ])
    if (r.error) throw new Error(r.error.message)
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'eval failed')
    return r.result?.result?.value
  }
  await send('Runtime.enable')

  // The first page load must be done before anything is put in the page (a load wipes it).
  // 30 s: the first start right after a build is slow (Windows scans the new exe), later ones take ~1 s.
  // Asked again each time: a question put to a page that is still loading is lost with it.
  let ready = false
  for (const end = Date.now() + 30_000; !ready && Date.now() < end; await sleep(50)) ready = await ev(`return !!document.querySelector('main h1')`).catch(() => false)
  check('starts and shows Home', ready, ready ? `${Math.round(performance.now() - t0)} ms` : '')

  // Helpers inside the page: find buttons by label (French or English), read the player.
  await ev(`
    window.__s = {
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      btn: (re) => [...document.querySelectorAll('button')].find((b) => re.test(b.getAttribute('aria-label') || b.title || b.textContent || '')),
      label: () => document.querySelector('.player-bar span[title]')?.textContent ?? '',
    }
    const p = HTMLMediaElement.prototype.play
    window.__decks = new Set()
    HTMLMediaElement.prototype.play = function () { window.__decks.add(this); return p.apply(this, arguments) }
  `)


  // 1. A stream plays and its time moves.
  const stream = await ev(`
    document.querySelectorAll('aside .nav-item')[1].click(); await __s.sleep(300)
    const input = document.querySelector('main input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Damso Macarena')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    for (let i = 0; i < 60 && !document.querySelector('main .track-row'); i++) await __s.sleep(100)
    document.querySelector('main .track-row')?.click()
    for (let i = 0; i < 80; i++) { const el = [...window.__decks].find((d) => !d.paused && d.currentTime > 1); if (el) return { t: el.currentTime, label: __s.label() }; await __s.sleep(100) }
    return null`)
  check('a stream plays', stream, stream ? `${stream.t.toFixed(1)} s, ${stream.label}` : 'no sound after 8 s')
  check('stream quality label is a streaming tier', stream && !/Lossless/.test(stream.label), stream?.label)

  // 2. Synced lyrics: the sung line stays in view while the song plays.
  const lyrics = await ev(`
    if (!/Paroles|Lyrics/.test(document.querySelector('aside.slide-in h2')?.textContent || '')) __s.btn(/^(Paroles|Lyrics)$/)?.click()
    for (let i = 0; i < 100 && !document.querySelector('aside.slide-in [data-line]'); i++) await __s.sleep(100)
    if (!document.querySelector('aside.slide-in [data-line]')) return null
    const el = [...window.__decks].find((d) => !d.paused); el.currentTime = 40
    const pane = document.querySelector('aside.slide-in .edge-fade'), pos = []
    for (let i = 0; i < 8; i++) {
      await __s.sleep(1000)
      const line = [...document.querySelectorAll('aside.slide-in [data-line]')].find((b) => b.className.includes('text-zs-text/55'))
      if (line) { const p = pane.getBoundingClientRect(), l = line.getBoundingClientRect(); pos.push(Math.round((l.top - p.top) / p.height * 100)) }
    }
    return pos`)
  check('synced lyrics appear', lyrics, lyrics ? '' : 'no synced lines in 10 s')
  check('the sung line stays in view', lyrics?.length && lyrics.every((p) => p >= 0 && p <= 85), lyrics?.join(' '))

  // 3. A lossless file on this PC: badge in the list, Hi-Res label in the player.
  const local = await ev(`
    await window.zsound.localRescan()
    document.querySelectorAll('aside .nav-item')[2].click(); await __s.sleep(500)
    ;[...document.querySelectorAll('main .card')].find((c) => /Sur ce PC|On this PC/.test(c.innerText))?.click(); await __s.sleep(800)
    const row = [...document.querySelectorAll('main .track-row')].find((r) => /HiRes Tone/.test(r.innerText))
    if (!row) return null
    const tag = /LOSSLESS/.test(row.innerText)
    row.click()
    for (let i = 0; i < 40; i++) { if (/Lossless/.test(__s.label())) break; await __s.sleep(100) }
    return { tag, label: __s.label() }`)
  check('local file listed with LOSSLESS tag', local?.tag)
  check('player says Hi-Res Lossless', local && /Hi-Res Lossless/.test(local.label), local?.label)

  // 4. Back to a stream: never shows the previous file's Lossless label.
  const back = await ev(`
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', ctrlKey: true, bubbles: true }))
    const seen = []
    for (let i = 0; i < 40; i++) { await __s.sleep(100); const l = __s.label(); if (seen.at(-1) !== l) seen.push(l) }
    return seen`)
  check('no stale Lossless label after leaving the file', back?.length && !/Lossless/.test(back.at(-1)), back?.join(' > '))

  // 5. Network cut. With a file on this PC queued behind two streams: the stream that cannot load gives way to it.
  const jump = await ev(`
    const queue = async (row) => {
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 500, clientY: 300 })); await __s.sleep(300)
      ;[...document.querySelectorAll('[role=menu] button')].find((b) => /file d|queue/i.test(b.textContent) && !/suivant|next/i.test(b.textContent))?.click(); await __s.sleep(200)
    }
    const title = () => document.querySelector('.player-bar')?.innerText.split(String.fromCharCode(10))[0] ?? ''
    document.querySelectorAll('aside .nav-item')[1].click(); await __s.sleep(300)
    const input = document.querySelector('main input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Ninho')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    // Wait for the new results: the previous search's rows stay on screen until they arrive.
    for (let i = 0; i < 80 && !/Ninho/i.test(document.querySelector('main .track-row')?.innerText ?? ''); i++) await __s.sleep(100)
    const rows = [...document.querySelectorAll('main .track-row')]
    rows[0].click(); await __s.sleep(3000)
    // Offline before queuing: queued songs are preloaded on the spot, so they could not need the jump.
    await window.zsound.testOffline(true)
    // Every message from the cut on: one message per outage, it may already be the "waiting" one.
    const toasts = []
    const watch = new MutationObserver(() => { const t = document.querySelector('[role=status]')?.textContent; if (t && !toasts.includes(t)) toasts.push(t) })
    watch.observe(document.body, { childList: true, subtree: true, characterData: true })
    for (const r of rows.slice(2, 5)) await queue(r)
    document.querySelectorAll('aside .nav-item')[2].click(); await __s.sleep(500)
    ;[...document.querySelectorAll('main .card')].find((c) => /Sur ce PC|On this PC/.test(c.innerText))?.click(); await __s.sleep(800)
    await queue([...document.querySelectorAll('main .track-row')].find((r) => /HiRes Tone/.test(r.innerText)))
    // Skip until the file plays; streams already preloaded may play first. The jump message proves the jump did it.
    const seen = [title()]
    // Shortcuts are ignored while typing: leave the search box first.
    ;(document.activeElement)?.blur?.()
    for (let skip = 0; skip < 4 && !/HiRes Tone/.test(title()); skip++) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', ctrlKey: true, bubbles: true }))
      for (let i = 0; i < 30 && !/HiRes Tone/.test(title()); i++) { if (seen.at(-1) !== title()) seen.push(title()); await __s.sleep(100) }
    }
    watch.disconnect()
    return { title: title(), toast: toasts.find((t) => /connexion|connection/i.test(t)) ?? '', seen: seen.join(' > '), all: toasts.join(' | ') }`)
  check('offline: goes on with a song on this PC', /HiRes Tone/.test(jump?.title ?? '') && jump?.toast, `${jump?.seen} > ${jump?.title} / ${jump?.toast || 'no offline message; seen: ' + jump?.all}`)

  // Nothing playable offline left: it waits (no stop, one message), then plays by itself when the network is back.
  const offline = await ev(`
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', ctrlKey: true, bubbles: true }))
    await __s.sleep(300)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', ctrlKey: true, bubbles: true }))
    let toast = ''
    for (let i = 0; i < 60; i++) { const t = document.querySelector('[role=status]')?.textContent ?? ''; if (/connexion|connection/i.test(t)) toast = t; await __s.sleep(100) }
    return { toast, waiting: !!__s.btn(/^Pause$/) }`)
  check('offline: waits instead of stopping', offline?.waiting && /connexion|connection/i.test(offline.toast), offline?.toast)
  await ev('await window.zsound.testOffline(false)')
  const resumed = await ev(`
    for (let i = 0; i < 150; i++) { const el = [...window.__decks].find((d) => !d.paused && d.currentTime > 0.5); if (el) return true; await __s.sleep(100) }
    return false`)
  check('network back: plays again by itself', resumed)

  // YouTube refuses a song past its first seconds: it goes on from its other source, where it was.
  const refused = await ev(`
    document.querySelectorAll('aside .nav-item')[1].click(); await __s.sleep(300)
    const input = document.querySelector('main input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Stromae')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    for (let i = 0; i < 80 && !/Stromae/i.test(document.querySelector('main .track-row')?.innerText ?? ''); i++) await __s.sleep(100)
    await __s.sleep(4000) // the first seconds of the songs on screen get fetched
    await window.zsound.testRefuse(true)
    const row = [...document.querySelectorAll('main .track-row')][3], name = () => document.querySelector('.player-bar')?.innerText.split(String.fromCharCode(10))[0]
    row.click()
    const deck = () => [...window.__decks].find((d) => !d.paused && d.currentTime > 0.5)
    for (let i = 0; i < 80 && !deck(); i++) await __s.sleep(100)
    const title = name(), first = __s.label(), t0 = performance.now()
    let max = 0
    for (let i = 0; i < 350 && max < 25; i++) { max = Math.max(max, deck()?.currentTime ?? 0); await __s.sleep(100) }
    await window.zsound.testRefuse(false)
    return { ok: max >= 25 && name() === title, text: title + ': ' + first + ' > ' + __s.label() + ', 0:25 reached after ' + Math.round((performance.now() - t0) / 1000) + ' s' }`)
  check('a song YouTube refuses goes on from its other source', refused?.ok, refused?.text)

  // YouTube refusing every song for a while: after three it waits instead of running through the queue, then plays.
  const blocked = await ev(`
    await window.zsound.testRefuse('all')
    const input = document.querySelector('main input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Daft Punk')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    for (let i = 0; i < 80 && !/Daft Punk/i.test(document.querySelector('main .track-row')?.innerText ?? ''); i++) await __s.sleep(100)
    await __s.sleep(1500)
    const name = () => document.querySelector('.player-bar')?.innerText.split(String.fromCharCode(10))[0]
    const seen = [name()]
    let toast = ''
    ;[...document.querySelectorAll('main .track-row')][2].click()
    for (let i = 0; i < 200 && !toast; i++) {
      const t = document.querySelector('[role=status]')?.textContent ?? ''
      if (/YouTube/.test(t)) toast = t
      if (seen.at(-1) !== name()) seen.push(name())
      await __s.sleep(100)
    }
    const waitingOn = name()
    await __s.sleep(3000)
    const stayed = name() === waitingOn
    await window.zsound.testRefuse(false)
    const deck = () => [...window.__decks].find((d) => !d.paused && d.currentTime > 0.5)
    for (let i = 0; i < 250 && !deck(); i++) await __s.sleep(100)
    return { ok: !!toast && stayed && seen.length <= 4 && !!deck() && name() === waitingOn, text: seen.join(' > ') + ' / ' + (toast || 'no message') + ' / plays again: ' + !!deck() }`)
  check('YouTube refusing everything: waits, then plays again', blocked?.ok, blocked?.text)

  // 6. Every page opens without the "this page ran into a problem" screen.
  const pages = await ev(`
    const bad = []
    for (const [i, n] of [...document.querySelectorAll('aside .nav-item')].entries()) {
      n.click(); await __s.sleep(900)
      if (/rencontré un problème|ran into a problem/.test(document.querySelector('main')?.innerText || '')) bad.push(i)
    }
    return bad`)
  check('every page opens', pages && !pages.length, pages?.length ? `broken: ${pages}` : '')

  check('no JavaScript errors', !errors.length, errors.slice(0, 3).join(' | '))
} catch (e) {
  check('run', false, String(e.message ?? e))
} finally {
  ws?.close()
  // Only the process tree this script started.
  try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* already gone */ }
  await sleep(1500)
  try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* a file still locked: left in %TEMP% */ }
}

const failed = results.filter((r) => !r.ok)
console.log(failed.length ? `\nSMOKE FAILED: ${failed.length} of ${results.length}` : `\nSMOKE OK: ${results.length} checks`)
process.exit(failed.length ? 1 : 0)
