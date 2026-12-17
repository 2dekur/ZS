import { app, BrowserWindow, ipcMain, shell, nativeTheme, protocol, net, Tray, Menu, nativeImage, globalShortcut, clipboard, dialog } from 'electron'
import path from 'path'
import fs from 'fs'
import * as ytm from './ytmusic'
import { resolve, resolveVideo, initEngine, type AudioFormat, type Resolved } from './zsengine'
import { pick, describe, autoTier, type Quality } from './zsquality'
import * as zsbuf from './zsbuffer'
import { initState, getItem, setItem, flushState, savedSettings } from './state'
import { importLink, songOf, clipOf } from './importer'
import { isNewer } from './version'
import * as zslyrics from './zslyrics'
import * as autoeq from './autoeq'
import * as remote from './remote'
import * as together from './together'
import * as local from './local'
import { vividColor } from './color'
import crypto from 'crypto'
import { setActivity, discordAvailable, type Playing } from './discord'
import * as offline from './offline'
import type { Track } from './ytmusic'

nativeTheme.themeSource = 'dark'

// One Zsound at a time: a second launch just brings the running one back.
if (!app.requestSingleInstanceLock()) app.exit(0)
// Must match the installer's appId, or Windows drops our notifications (new releases).
app.setAppUserModelId('com.zsound.app')

// Read before app ready: hardware acceleration can only be switched at launch.
const prefsFile = path.join(app.getPath('userData'), 'prefs.json')
function readPrefs(): { hardwareAcceleration: boolean; remoteKey?: string } {
  try { return { hardwareAcceleration: true, ...JSON.parse(fs.readFileSync(prefsFile, 'utf8')) } } catch { return { hardwareAcceleration: true } }
}
const launchPrefs = readPrefs()
if (!launchPrefs.hardwareAcceleration) app.disableHardwareAcceleration()

protocol.registerSchemesAsPrivileged([
  { scheme: 'zsa', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } },
])

let mainWindow: BrowserWindow | null = null
let miniWindow: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
let lang = 'fr'
let nowPlaying: Playing | null = null
let nowPlayingAt = 0

const webPreferences = {
  preload: path.join(__dirname, 'preload.js'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  webSecurity: true,
  spellcheck: false,
  autoplayPolicy: 'no-user-gesture-required' as const,
  v8CacheOptions: 'bypassHeatCheck' as const,
}

function loadRenderer(win: BrowserWindow, hash = '') {
  if (process.env.VITE_DEV_SERVER_URL) win.loadURL(`${process.env.VITE_DEV_SERVER_URL}${hash ? `#${hash}` : ''}`)
  else win.loadFile(path.join(__dirname, '../dist/index.html'), hash ? { hash } : undefined)
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
}

let xmas = false // Christmas theme on (the renderer decides): the window, taskbar and tray icon get the snowy one
const iconPath = () => path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, '../build'), xmas ? 'icon-noel.png' : 'icon.png')

function showMain() {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

// electron-updater is big: load it only when the updater is actually used (keeps it off the startup path).
type Updater = typeof import('electron-updater').autoUpdater
let updater: Promise<Updater> | null = null
const loadUpdater = () => (updater ??= import('electron-updater').then((m) => { setupUpdater(m.autoUpdater); return m.autoUpdater }))

function sendTo(win: BrowserWindow | null, channel: string, ...args: unknown[]) {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, ...args)
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    frame: false,
    backgroundColor: '#05070d',
    icon: iconPath(),
    webPreferences,
    // Shown right away on the dark background (the splash paints next): no wait for the first frame.
    // Launched at Windows startup (--hidden): stays in the tray until the user opens Zsound.
    show: !process.argv.includes('--hidden'),
  })
  // Closing hides to the tray (music keeps playing) unless turned off in Settings.
  mainWindow.on('close', (e) => {
    if (quitting || savedSettings().closeToTray === false) return
    e.preventDefault()
    mainWindow?.hide()
  })
  mainWindow.on('closed', () => { mainWindow = null })
  mainWindow.on('show', () => updateThumbar())
  // A renderer crash (out of memory, GPU driver) would leave a blank window: reload it, at most 3 times a minute.
  const crashes: number[] = []
  mainWindow.webContents.on('render-process-gone', (_e, d) => {
    logError('renderer gone', `${d.reason} (${d.exitCode})`)
    if (d.reason === 'clean-exit' || !mainWindow) return
    const now = Date.now()
    crashes.push(now)
    if (crashes.filter((t) => now - t < 60_000).length > 3) return
    setTimeout(() => { if (mainWindow && !mainWindow.isDestroyed()) loadRenderer(mainWindow) }, 800)
  })
  mainWindow.webContents.on('unresponsive', () => logError('renderer unresponsive', ''))
  loadRenderer(mainWindow)
}

// Errors go to userData/zsound.log (kept under 256 KB) instead of taking the app down.
function logError(what: string, detail: unknown) {
  try {
    const file = path.join(app.getPath('userData'), 'zsound.log')
    if ((fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0) > 256_000) fs.renameSync(file, `${file}.old`)
    fs.appendFileSync(file, `${new Date().toISOString()} ${what}: ${String((detail as Error)?.stack ?? detail).slice(0, 2000)}\n`)
  } catch { /* disk full: nothing more to do */ }
}
process.on('uncaughtException', (e) => logError('uncaught', e))
process.on('unhandledRejection', (e) => logError('unhandled rejection', e))
app.on('child-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') logError(`${d.type} gone`, `${d.reason} (${d.exitCode})`) })

function toggleMini() {
  if (miniWindow) return miniWindow.close()
  miniWindow = new BrowserWindow({
    width: 380,
    height: 96,
    resizable: false,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: '#0b1020',
    icon: iconPath(),
    webPreferences,
  })
  miniWindow.on('closed', () => { miniWindow = null })
  miniWindow.webContents.once('did-finish-load', () => sendTo(miniWindow, 'np:state', nowPlaying))
  loadRenderer(miniWindow, 'mini')
}

const label = (fr: string, en: string) => (lang === 'fr' ? fr : en)

function updateTray() {
  if (!tray) return
  tray.setToolTip(nowPlaying ? `${nowPlaying.title} · ${nowPlaying.artist}`.slice(0, 120) : 'Zsound')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: nowPlaying ? `${nowPlaying.title} · ${nowPlaying.artist}`.slice(0, 60) : 'Zsound', enabled: false },
    { type: 'separator' },
    { label: nowPlaying?.playing ? label('Pause', 'Pause') : label('Lecture', 'Play'), click: () => sendCommand('toggle') },
    { label: label('Suivant', 'Next'), click: () => sendCommand('next') },
    { label: label('Précédent', 'Previous'), click: () => sendCommand('previous') },
    { type: 'separator' },
    { label: label('Afficher Zsound', 'Show Zsound'), click: showMain },
    { label: label('Mini-lecteur', 'Mini player'), click: toggleMini },
    { type: 'separator' },
    { label: label('Quitter', 'Quit'), click: () => { quitting = true; app.quit() } },
  ]))
}

const trayIcon = () => nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 })
function createTray() {
  tray = new Tray(trayIcon())
  tray.on('click', showMain)
  updateTray()
}

function sendCommand(cmd: string) {
  sendTo(mainWindow, 'player:command', cmd)
}

const QUALITIES: Quality[] = ['low', 'normal', 'high', 'zs']
// Auto (Settings): one tier per song, picked from the measured download speed when the song starts and never changed
// mid-song (another stream would break playback). Without a song (downloads), Auto is the best.
const autoTiers = new Map<string, Quality>()
const asQuality = (q: unknown, id?: string): Quality => {
  if (q !== 'auto') return QUALITIES.includes(q as Quality) ? (q as Quality) : 'zs'
  if (!id) return 'zs'
  let tier = autoTiers.get(id)
  if (!tier) {
    tier = autoTier(zsbuf.speedKbps())
    autoTiers.set(id, tier)
    if (autoTiers.size > 300) autoTiers.delete(autoTiers.keys().next().value!)
  }
  return tier
}
const asId = (id: unknown): string => {
  if (typeof id !== 'string' || !/^[\w-]{11}$/.test(id)) throw new Error('bad video id')
  return id
}
const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '')

let lastQuality: Quality = 'zs'

// Sources YouTube refused for a song ("<id> <client>") and until when: its other source plays meanwhile.
const refused = new Map<string, number>()
const sourceOf = (id: string, f: AudioFormat) => `${id} ${f.headers['User-Agent'] ?? ''}`
function refusedUasFor(id: string): Set<string> {
  const now = Date.now()
  const out = new Set<string>()
  const prefix = `${id} `
  for (const [k, exp] of refused) {
    if (!k.startsWith(prefix)) continue
    if (exp < now) refused.delete(k)
    else out.add(k.slice(prefix.length))
  }
  return out
}
function refuse(id: string, f: AudioFormat) {
  refused.set(sourceOf(id, f), Date.now() + 600_000)
  if (refused.size > 200) refused.delete(refused.keys().next().value!)
  logError('stream', `${id}:${f.itag} refused by YouTube: trying its other source`)
  sendTo(mainWindow, 'stream:refused', id)
}
const isOpusFormat = (f: AudioFormat) => /opus/i.test(f.codec) || /webm/i.test(f.mime)
async function resolveUsable(id: string, force = false, wantOpus = false): Promise<Resolved | null> {
  let r = await resolve(id, { force })
  let formats = r?.formats.filter((f) => (refused.get(sourceOf(id, f)) ?? 0) < Date.now()) ?? []
  const skipUas = refusedUasFor(id)
  if (skipUas.size && (!formats.length || (wantOpus && !formats.some(isOpusFormat)))) {
    const fresh = await resolve(id, { force: true, skipUas })
    if (fresh?.formats.length) {
      r = fresh
      formats = fresh.formats.filter((f) => (refused.get(sourceOf(id, f)) ?? 0) < Date.now())
    }
  }
  if (!formats.length && r?.formats.length) {
    // Never lock out a track permanently: clear expired/blocked state and fall back cleanly.
    const prefix = `${id} `
    for (const k of [...refused.keys()]) if (k.startsWith(prefix)) refused.delete(k)
    formats = r.formats
  }
  return r && formats.length ? { ...r, formats } : null
}
// The file each player element is reading, by its address: the rest of it can never come from another file.
const reading = new Map<string, number>()
function markReading(url: string, itag: number) {
  reading.set(url, itag)
  if (reading.size > 50) reading.delete(reading.keys().next().value!)
}

async function bufferStream(id: string, whole: boolean) {
  if (offline.has(id)) return
  const r = await resolveUsable(id, false, lastQuality === 'zs')
  const f = r && pick(r, lastQuality)
  if (f) (whole ? zsbuf.fill : zsbuf.warm)(`${id}:${f.itag}`, f)
}

// zsa://stream/<videoId>?q=<quality>: serves the audio from ZS Buffer (RAM) when it can, else proxies it,
// so the renderer can run it through Web Audio.
async function handleAudio(req: Request, trackQuality = true): Promise<Response> {
  const u = new URL(req.url)
  const id = asId(u.pathname.replace(/^\//, ''))
  // Music on this PC: covers from the file tags (zsa://cover/<id>), audio straight from disk.
  if (u.hostname === 'cover') return local.cover(id)
  if (u.hostname === 'video') return handleVideo(id, req.headers.get('range'), Number(u.searchParams.get('max')) || 0)
  if (local.has(id)) return local.serve(id, req.headers.get('range'))
  const q = asQuality(u.searchParams.get('q'), id)
  if (trackQuality) lastQuality = q
  if (offline.has(id)) return offline.serve(id, req.headers.get('range'))
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await resolveUsable(id, attempt > 0, q === 'zs')
    const f = r && pick(r, q)
    if (!f) {
      logError('stream', `${id} no stream found (${q}), try ${attempt + 1}`)
      return new Response('stream unavailable', { status: 502 })
    }
    if (u.searchParams.has('n') && (reading.get(req.url) ?? f.itag) !== f.itag) {
      return new Response('another file now: load it again', { status: 502 })
    }
    if (attempt === 0) {
      const key = `${id}:${f.itag}`
      zsbuf.fill(key, f)
      const fromMemory = zsbuf.serve(key, f, req.headers.get('range'))
      if (fromMemory) {
        if (u.searchParams.has('n')) markReading(req.url, f.itag)
        return fromMemory
      }
    }
    const headers = new Headers(f.headers)
    const range = req.headers.get('range')
    if (range) headers.set('Range', range)
    const res = await net.fetch(f.url, { headers })
    if (res.status === 403 || res.status === 410) {
      if (attempt === 0) await ytm.refreshVisitor().catch(() => null)
      else refuse(id, f)
      continue
    }
    if (res.ok && u.searchParams.has('n')) markReading(req.url, f.itag)
    const out = new Headers({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' })
    for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const v = res.headers.get(k)
      if (v) out.set(k, v)
    }
    return new Response(res.body, { status: res.status, headers: out })
  }
  logError('stream', `${id} refused twice`)
  return new Response('stream expired', { status: 502 })
}

// zsa://video/<videoId>?max=<height>: the picture of a music video, that size at most, or (0) the best one the
// connection can follow. Asked from YouTube
// 1 MB at a time (a longer request is slowed down to about playback speed), as the player reads it.
async function handleVideo(id: string, range: string | null, max: number): Promise<Response> {
  const formats = await resolveVideo(id)
  const speed = zsbuf.speedKbps() ?? 6000
  let f = formats.find((x) => (max ? x.height <= max : x.kbps * 1.5 <= speed)) ?? formats.at(-1)
  if (!f) return new Response('no video', { status: 502 })
  const { size, itag } = f
  const [start, end] = zsbuf.parseRange(range, size)
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  let at = start
  let aborted = false
  const ctl = new AbortController()
  const get = () => net.fetch(f!.url, {
    headers: { ...f!.headers, Range: `bytes=${at}-${Math.min(at + 1_048_575, end)}` },
    signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(15_000)]),
  })
  const body = new ReadableStream<Uint8Array>({
    async pull(c) {
      if (aborted) return
      if (at > end) return c.close()
      let res = await get()
      if (res.status === 403 || res.status === 410) {
        f = (await resolveVideo(id, true)).find((x) => x.itag === itag && x.size === size)
        if (f) res = await get()
      }
      if (res.status !== 206) {
        logError('video', `${id}:${itag} HTTP ${res.status} at ${at} of ${size}`)
        throw new Error(`video HTTP ${res.status}`)
      }
      const part = new Uint8Array(await res.arrayBuffer())
      if (aborted) return
      at += part.length
      c.enqueue(part)
    },
    cancel() {
      aborted = true
      ctl.abort()
    },
  })
  return new Response(body, {
    status: range ? 206 : 200,
    headers: { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) },
  })
}

// Average colour of a cover, from a 16 px copy, for the dynamic background tint.
async function coverColor(url: string): Promise<[number, number, number] | null> {
  if (new URL(url).protocol !== 'https:') return null
  const small = url.replace(/=w\d+-h\d+/, '=w16-h16')
  const img = nativeImage.createFromBuffer(Buffer.from(await (await net.fetch(small, { signal: AbortSignal.timeout(8000) })).arrayBuffer()))
  if (img.isEmpty()) return null
  return vividColor(img.resize({ width: 16, height: 16 }).toBitmap())
}

// --- updates: check only, the user decides to download ---
function htmlToText(notes: unknown): string {
  const raw = Array.isArray(notes) ? notes.map((n: any) => n?.note ?? '').join('\n') : String(notes ?? '')
  return raw
    .replace(/<\s*(br|\/p|\/li|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 2000)
}

function sendUpdate(state: object) {
  sendTo(mainWindow, 'update:state', state)
}

function setupUpdater(autoUpdater: Updater) {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  // Our order, not semver's: from 0.1.71, 0.1.8 looks like a step back to the updater. Only a newer one ever gets through.
  autoUpdater.allowDowngrade = true
  autoUpdater.isUpdateSupported = (info) => isNewer(info.version, app.getVersion())
  autoUpdater.on('checking-for-update', () => sendUpdate({ status: 'checking' }))
  autoUpdater.on('update-available', (info) => sendUpdate({ status: 'available', version: info.version, notes: htmlToText(info.releaseNotes) }))
  autoUpdater.on('update-not-available', () => sendUpdate({ status: 'latest' }))
  autoUpdater.on('download-progress', (p) => sendUpdate({ status: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (info) => sendUpdate({ status: 'ready', version: info.version }))
  autoUpdater.on('error', (e) => {
    const message = String(e?.message ?? e).split('\n')[0].slice(0, 200)
    // No release published yet means nothing newer exists.
    if (/No published versions|latest\.yml|404/i.test(message)) sendUpdate({ status: 'latest' })
    else sendUpdate({ status: 'error', message })
  })
}

// Release smoke test only (ZSOUND_SMOKE=1, set by scripts/smoke.mjs): a switch that makes the engine's network fail,
// to check that playback waits and comes back. It can do nothing else; without the variable it does not exist.
if (process.env.ZSOUND_SMOKE === '1') {
  let offline = false
  const cut = () => Promise.reject(new TypeError('net::ERR_INTERNET_DISCONNECTED (smoke test)'))
  const netFetch = net.fetch.bind(net)
  net.fetch = ((...a: Parameters<typeof net.fetch>) => (offline ? cut() : netFetch(...a))) as typeof net.fetch
  const nodeFetch = globalThis.fetch
  globalThis.fetch = ((...a: Parameters<typeof fetch>) => (offline ? cut() : nodeFetch(...a))) as typeof fetch
  ipcMain.handle('test:offline', (_e, on) => { offline = on === true })
  // YouTube refusing a song (HTTP 403): every Opus file, as it does for a song it blocks for one session.
  let refuseOpus = false
  const open = net.fetch
  net.fetch = ((...a: Parameters<typeof net.fetch>) =>
    refuseOpus && /[?&]itag=(249|250|251)(&|$)/.test(String(a[0])) ? Promise.resolve(new Response(null, { status: 403 })) : open(...a)) as typeof net.fetch
  ipcMain.handle('test:refuse', (_e, on) => { refuseOpus = on === true })
}

initState(app.getPath('userData'))
zsbuf.setTroubleLog((what) => logError('stream', what))
zsbuf.setFreshAddress(async (key, attempt) => {
  const [id, itag] = key.split(':')
  const find = (r: Resolved | null) => r?.formats.find((f) => f.itag === Number(itag)) ?? null
  if (attempt > 2) {
    const f = find(await resolve(id))
    if (f) refuse(id, f)
    return null
  }
  // YouTube refuses some songs to one anonymous session only: asking again from the same one changes nothing.
  if (attempt === 2) await ytm.refreshVisitor().catch(() => null)
  return find(await resolve(id, { force: true }))
})

app.whenReady().then(() => {
  lang = app.getLocale().startsWith('fr') ? 'fr' : 'en'
  ytm.setLocale(app.getLocale().split('-')[0] || 'en', app.getLocaleCountryCode() || 'US')
  protocol.handle('zsa', (req) => handleAudio(req).catch((e) => new Response(String(e.message), { status: 500 })))
  // Window first: the renderer boots in its own process while the rest initialises here.
  createWindow()
  const resources = app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources')
  initEngine({ userData: app.getPath('userData'), bundledYtdlp: path.join(resources, 'bin', 'ytdlp', 'yt-dlp.exe') })
  offline.initOffline(app.getPath('userData'), (s) => sendTo(mainWindow, 'offline:state', s))
  zslyrics.initLyrics(app.getPath('userData'))
  local.initLocal(app.getPath('userData'))
  // New or changed files in the music folders, picked up in the background.
  if (local.folders().length) setTimeout(() => { local.scan().then(() => sendTo(mainWindow, 'local:changed')).catch(() => {}) }, 15_000)
  createTray()
  setGlobalKeys(savedSettings().globalKeys !== false)
  if (savedSettings().remote) void startRemote()
  if (app.isPackaged) setTimeout(() => loadUpdater().then((u) => u.checkForUpdates()).catch(() => {}), 4000)
})

// Media controls from anywhere in Windows, even when Zsound is in the background.
const GLOBAL_KEYS: [string, string][] = [
  ['Control+Alt+Space', 'toggle'], ['Control+Alt+Right', 'next'], ['Control+Alt+Left', 'previous'],
  ['Control+Alt+Up', 'volup'], ['Control+Alt+Down', 'voldown'],
]
function setGlobalKeys(on: boolean) {
  globalShortcut.unregisterAll()
  if (on) for (const [accel, cmd] of GLOBAL_KEYS) globalShortcut.register(accel, () => sendCommand(cmd))
}
app.on('will-quit', () => globalShortcut.unregisterAll())

app.on('second-instance', showMain)
// Phone remote: the key lives in prefs.json so the phone's bookmark survives restarts.
function startRemote() {
  let key = readPrefs().remoteKey
  if (!key || !/^[0-9a-f]{64}$/.test(key)) {
    key = crypto.randomBytes(32).toString('hex')
    fs.mkdirSync(path.dirname(prefsFile), { recursive: true })
    fs.writeFileSync(prefsFile, JSON.stringify({ ...readPrefs(), remoteKey: key }))
  }
  // Position moves on between now-playing updates: send where the song really is.
  const state = () => nowPlaying && { ...nowPlaying, position: nowPlaying.position + (nowPlaying.playing ? (Date.now() - nowPlayingAt) / 1000 : 0) }
  return remote.start(key, state, sendCommand)
}
// Listen together: friends on the same Wi-Fi hear what plays here, in sync, from a link (AAC: every browser plays it).
ipcMain.handle('together:set', async (_e, on) => {
  if (on !== true) { together.stop(); return null }
  const state = () => nowPlaying?.id ? {
    id: nowPlaying.id, title: nowPlaying.title, artist: nowPlaying.artist, thumbnail: nowPlaying.thumbnail, duration: nowPlaying.duration,
    playing: nowPlaying.playing, position: nowPlaying.position + (nowPlaying.playing ? (Date.now() - nowPlayingAt) / 1000 : 0),
  } : null
  return together.start(state, (id, range) =>
    handleAudio(new Request(`zsa://stream/${id}?q=high`, { headers: range ? { range } : {} }), false),
  )
})
ipcMain.handle('together:info', () => ({ url: together.link(), listeners: together.listeners() }))

ipcMain.handle('remote:set', async (_e, on) => {
  if (on !== true) { remote.stop(); return null }
  return startRemote()
})

app.on('before-quit', () => {
  remote.stop()
  together.stop()
  quitting = true
  flushState()
  setActivity(null, false)
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

ipcMain.on('window:minimize', (e) => BrowserWindow.fromWebContents(e.sender)?.minimize())
ipcMain.on('window:maximize', () => {
  if (mainWindow?.isMaximized()) mainWindow.unmaximize()
  else mainWindow?.maximize()
})
ipcMain.on('window:close', (e) => BrowserWindow.fromWebContents(e.sender)?.close())

// Persistent state (sync get at startup, async set).
ipcMain.on('store:get', (e, key) => { e.returnValue = getItem(str(key, 100)) })
ipcMain.on('store:set', (_e, key, value) => setItem(str(key, 100), typeof value === 'string' ? value : null))

// The desktop and the taskbar show the icon of Zsound's shortcuts, not the window's: only those that open this
// very program change, and they get the program's own icon back when the theme is off.
// Never read a shortcut that isn't named Zsound: readShortcutLink takes the whole app down on some of them.
function setShortcutIcons(on: boolean) {
  if (!app.isPackaged || process.platform !== 'win32') return
  const exe = process.execPath
  const icon = on ? path.join(process.resourcesPath, 'icon-noel.ico') : exe
  const roaming = app.getPath('appData')
  for (const dir of [
    app.getPath('desktop'),
    path.join(roaming, 'Microsoft/Windows/Start Menu/Programs'),
    path.join(roaming, 'Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar'),
  ]) {
    let names: string[] = []
    try { names = fs.readdirSync(dir).filter((n) => /^zsound.*\.lnk$/i.test(n)) } catch { /* no such folder */ }
    for (const name of names) {
      const file = path.join(dir, name)
      try {
        const link = shell.readShortcutLink(file)
        if (link.target.toLowerCase() !== exe.toLowerCase() || (link.icon || exe).toLowerCase() === icon.toLowerCase()) continue
        if (!shell.writeShortcutLink(file, 'update', { target: link.target, icon, iconIndex: 0 })) logError('shortcut icon', name)
      } catch { /* a shortcut Windows can't read: not ours */ }
    }
  }
}

ipcMain.on('app:xmas', (_e, on) => {
  setShortcutIcons(on === true) // at every start too: the season may have ended while Zsound was closed
  if (xmas === (on === true)) return
  xmas = on === true
  for (const w of BrowserWindow.getAllWindows()) w.setIcon(iconPath())
  tray?.setImage(trayIcon())
})
ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  packaged: app.isPackaged,
  hardwareAcceleration: launchPrefs.hardwareAcceleration,
  hardwareAccelerationPref: readPrefs().hardwareAcceleration,
}))
ipcMain.handle('app:set-hwaccel', (_e, on) => {
  fs.mkdirSync(path.dirname(prefsFile), { recursive: true })
  fs.writeFileSync(prefsFile, JSON.stringify({ ...readPrefs(), hardwareAcceleration: on === true }))
  return on === true
})
ipcMain.on('app:relaunch', () => {
  quitting = true
  flushState()
  app.relaunch()
  app.exit(0)
})
ipcMain.on('app:lang', (_e, l) => {
  if (l !== 'fr' && l !== 'en') return
  lang = l
  ytm.setLocale(l, ytm.locale().gl)
  updateTray()
})
ipcMain.handle('update:check', () => (app.isPackaged ? loadUpdater().then((u) => u.checkForUpdates()).then(() => true).catch(() => false) : false))
ipcMain.handle('update:download', () => loadUpdater().then((u) => u.downloadUpdate()).then(() => true).catch(() => false))
ipcMain.on('update:install', () => { quitting = true; flushState(); loadUpdater().then((u) => u.quitAndInstall(false, true)) })

// Now playing: renderer → tray, mini player, Discord. Commands: tray / mini player → renderer.
// Taskbar thumbnail buttons (previous / play-pause / next). Icons are drawn by the renderer once.
let thumbIcons: Record<'previous' | 'play' | 'pause' | 'next', Electron.NativeImage> | null = null
function updateThumbar() {
  if (!mainWindow || !thumbIcons || process.platform !== 'win32') return
  const playing = nowPlaying?.playing === true
  mainWindow.setThumbarButtons([
    { tooltip: label('Précédent', 'Previous'), icon: thumbIcons.previous, flags: nowPlaying ? [] : ['disabled'], click: () => sendCommand('previous') },
    { tooltip: playing ? label('Pause', 'Pause') : label('Lecture', 'Play'), icon: playing ? thumbIcons.pause : thumbIcons.play, flags: nowPlaying ? [] : ['disabled'], click: () => sendCommand('toggle') },
    { tooltip: label('Suivant', 'Next'), icon: thumbIcons.next, flags: nowPlaying ? [] : ['disabled'], click: () => sendCommand('next') },
  ])
}
ipcMain.on('thumbar:icons', (_e, icons) => {
  const img = (u: unknown) => nativeImage.createFromDataURL(typeof u === 'string' && u.startsWith('data:image/png;base64,') && u.length < 200_000 ? u : '')
  thumbIcons = { previous: img(icons?.previous), play: img(icons?.play), pause: img(icons?.pause), next: img(icons?.next) }
  updateThumbar()
})

ipcMain.on('np:update', (_e, np) => {
  const wasPlaying = nowPlaying?.playing
  const hadTrack = !!nowPlaying
  nowPlaying = np && typeof np.title === 'string' ? np : null
  nowPlayingAt = Date.now()
  if (wasPlaying !== nowPlaying?.playing || hadTrack !== !!nowPlaying) updateThumbar()
  updateTray()
  miniWindow && sendTo(miniWindow, 'np:state', nowPlaying)
  setActivity(nowPlaying, savedSettings().discord === true)
})
ipcMain.on('player:command', (_e, cmd) => {
  if (['toggle', 'next', 'previous', 'volup', 'voldown'].includes(cmd)) sendCommand(cmd)
})
ipcMain.on('app:global-keys', (_e, on) => setGlobalKeys(on === true))
ipcMain.handle('app:startup', (_e, on?: boolean) => {
  if (typeof on === 'boolean') app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] })
  return app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin
})
ipcMain.handle('share:image', (_e, dataUrl) => {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,') || dataUrl.length > 8_000_000) return false
  clipboard.writeImage(nativeImage.createFromDataURL(dataUrl))
  return true
})

// Offline downloads.
const asTracks = (v: unknown): Track[] =>
  (Array.isArray(v) ? v : []).filter((t): t is Track => typeof t?.id === 'string' && /^[\w-]{11}$/.test(t.id) && typeof t.title === 'string').slice(0, 2000)
ipcMain.on('offline:download', (_e, tracks, q) => offline.enqueue(asTracks(tracks), asQuality(q)))
ipcMain.on('offline:remove', (_e, id) => { try { offline.remove(asId(id)) } catch { /* ignore bad ids */ } })
ipcMain.handle('offline:list', () => offline.list())
ipcMain.on('mini:toggle', toggleMini)
ipcMain.handle('discord:available', () => discordAvailable())

ipcMain.handle('ytm:search', (_e, q) => ytm.search(str(q)))
ipcMain.handle('ytm:suggestions', (_e, q) => ytm.suggestions(str(q)).catch(() => []))
ipcMain.handle('ytm:trackInfo', (_e, id) => ytm.trackInfo(asId(id)).catch(() => null))
// The song to play instead of a music video; one saved on this PC stays as it is.
ipcMain.handle('ytm:songOf', (_e, id) => (local.has(asId(id)) || offline.has(id) ? null : songOf(id)))
ipcMain.handle('ytm:clipOf', async (_e, id, known) => {
  if (local.has(asId(id))) return null
  const clip = known ? asId(known) : await clipOf(id).catch(() => null)
  // The "Clip" button is about to show: get its addresses and first seconds of sound now, a click then starts sooner.
  if (clip) { void resolveVideo(clip); bufferStream(clip, false).catch(() => {}) }
  return clip
})
ipcMain.handle('ytm:radio', (_e, id, playlistId) => ytm.radio(asId(id), /^[\w-]{2,80}$/.test(playlistId ?? '') ? playlistId : undefined))
// ZS Lyrics: real lyrics, then saved ZS AI transcriptions; translation under each line.
ipcMain.handle('lyrics:get', (_e, id, t) => zslyrics.getLyrics(asId(id), { title: str(t?.title), artist: str(t?.artist), duration: Number(t?.duration) || 0 }))
ipcMain.handle('lyrics:saveAi', (_e, id, lines, meta) => zslyrics.saveAi(asId(id), lines, meta))
ipcMain.handle('lyrics:translate', (_e, lines, to) => zslyrics.translate(lines, to))
// ZS Sound: headphone correction profiles (AutoEQ).
ipcMain.handle('autoeq:search', (_e, q) => autoeq.search(str(q, 100)).catch(() => []))
ipcMain.handle('autoeq:profile', (_e, path) => autoeq.profile(str(path, 300)).catch(() => null))
ipcMain.handle('ytm:home', () => ytm.home())
ipcMain.handle('ytm:searchAll', (_e, q) => ytm.searchAll(str(q)))
ipcMain.handle('ytm:searchKind', (_e, q, kind) => ytm.searchKind(str(q), kind))
ipcMain.handle('ytm:moods', () => ytm.moods())
// A mood or genre tile's picture: the cover of its first playlist (the same request opening the tile makes, cached).
ipcMain.handle('ytm:moodCover', (_e, params) => ytm.mood(str(params, 300)).then((s) => s.flatMap((x) => [...x.collections, ...x.tracks]).map((x) => x.thumbnail).find(Boolean) ?? null).catch(() => null))
ipcMain.handle('ytm:mood', (_e, params) => ytm.mood(str(params, 200)))
ipcMain.on('window:show', showMain)
ipcMain.on('window:fullscreen', (e, on) => {
  const w = BrowserWindow.fromWebContents(e.sender)
  w?.setFullScreen(typeof on === 'boolean' ? on : !w.isFullScreen())
})
// Library backup: the renderer hands us JSON to save, or reads one back.
ipcMain.handle('backup:save', async (e, json) => {
  if (typeof json !== 'string' || json.length > 50_000_000) return false
  const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender)!, {
    defaultPath: `zsound-backup-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: 'Zsound backup', extensions: ['json'] }],
  })
  if (canceled || !filePath) return false
  fs.writeFileSync(filePath, json)
  return true
})
// Music on this PC.
ipcMain.handle('local:list', () => local.list())
ipcMain.handle('local:folders', () => local.folders())
ipcMain.handle('local:add', async (e) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender)!, { properties: ['openDirectory'] })
  return canceled || !filePaths[0] ? null : local.addFolder(filePaths[0])
})
ipcMain.handle('local:remove', (_e, dir) => (local.folders().includes(dir) ? local.removeFolder(dir) : local.list()))
ipcMain.handle('local:rescan', () => local.scan())
ipcMain.handle('local:edit', (_e, id, patch) => {
  const list = local.editTrack(asId(id), patch ?? {})
  sendTo(mainWindow, 'local:changed')
  return list
})

ipcMain.handle('backup:open', async (e) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender)!, {
    properties: ['openFile'],
    filters: [{ name: 'Zsound backup', extensions: ['json'] }],
  })
  if (canceled || !filePaths[0] || fs.statSync(filePaths[0]).size > 50_000_000) return null
  return fs.readFileSync(filePaths[0], 'utf8')
})
ipcMain.handle('ytm:collection', (_e, id, full) => ytm.collection(str(id), full === true ? 9 : 0))
ipcMain.handle('ytm:artist', (_e, id) => {
  if (!/^UC[\w-]{10,40}$/.test(str(id))) throw new Error('bad artist id')
  return ytm.artist(id)
})
ipcMain.handle('import:link', async (e, url) => {
  const res = await importLink(str(url, 500), (done, total) => {
    if (!e.sender.isDestroyed()) e.sender.send('import:progress', { done, total })
  })
  return { name: res.name, tracks: res.tracks, missed: res.missed.length }
})
// Is the internet reachable? A song that fails to load while offline waits for the network instead of being skipped.
ipcMain.handle('net:online', () => net.fetch('https://www.youtube.com/generate_204', { method: 'HEAD', signal: AbortSignal.timeout(3000) }).then((r) => r.status < 500, () => false))
ipcMain.handle('cover:color', (_e, url) => coverColor(str(url, 500)).catch(() => null))
// A cover as a data URL, for share images (a cover drawn straight from Google would block the canvas export).
ipcMain.handle('cover:data', async (_e, url) => {
  let u: URL
  try { u = new URL(str(url, 500)) } catch { return null }
  if (u.protocol !== 'https:' || !/(^|\.)(googleusercontent\.com|ytimg\.com)$/.test(u.hostname)) return null
  const res = await net.fetch(u.toString()).catch(() => null)
  if (!res?.ok) return null
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > 3_000_000) return null
  return `data:${res.headers.get('content-type') ?? 'image/jpeg'};base64,${buf.toString('base64')}`
})

// The first seconds of what a click will play: for a music video, its song.
async function warmClick(id: string) {
  const song = ytm.videos.has(id) && !offline.has(id) ? await songOf(id).catch(() => null) : null
  return bufferStream(song?.id ?? id, false)
}
ipcMain.on('stream:prefetch', (_e, id) => {
  if (local.has(id)) return
  try { warmClick(asId(id)).catch(() => {}) } catch { /* ignore bad ids */ }
})
// Songs on screen, top first: their first seconds are fetched two at a time so any click starts at once. A new list
// replaces the old one. Not on a slow link (the playing song comes first), and at most 60 per 10 minutes.
let visible: string[] = []
let warming = 0
const warmedAt = new Map<string, number>() // the last 10 minutes
function warmVisible() {
  for (const [id, at] of warmedAt) if (Date.now() - at > 600_000) warmedAt.delete(id)
  while (warming < 2 && visible.length && warmedAt.size < 60 && (zsbuf.speedKbps() ?? Infinity) >= 800) {
    const id = visible.shift()!
    if (warmedAt.has(id)) continue
    warmedAt.set(id, Date.now())
    warming++
    warmClick(id).catch(() => {}).finally(() => { warming--; warmVisible() })
  }
}
ipcMain.on('stream:visible', (_e, ids) => {
  if (!Array.isArray(ids)) return
  visible = ids.slice(0, 10).filter((id): id is string => typeof id === 'string' && /^[\w-]{11}$/.test(id) && !local.has(id))
  warmVisible()
})
ipcMain.on('stream:preload', (_e, id) => {
  if (local.has(id)) return
  try { bufferStream(asId(id), true).catch(() => {}) } catch { /* ignore bad ids */ }
})
ipcMain.handle('stream:stats', () => zsbuf.stats())
ipcMain.handle('stream:info', async (_e, id, q) => {
  if (local.has(asId(id))) return local.meta(id)
  if (offline.has(asId(id))) return offline.meta(id)
  const vid = asId(id)
  const quality = asQuality(q, vid)
  const r = await resolveUsable(vid, false, quality === 'zs')
  const f = r && pick(r, quality)
  return r && f ? describe(r, f, quality) : null
})
