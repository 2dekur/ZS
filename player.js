// Zsound mobile v0.0.1: search, queue, one <audio> element, lock-screen controls, synced lyrics, self-update.
'use strict'

const VERSION = '0.0.1' // keep in step with /version.json

const $ = (id) => document.getElementById(id)
const audio = $('audio-player') // the only audio element, reused for every track: iOS keeps it alive when locked
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* private mode */ } },
}

const state = {
  results: [],
  queue: [],
  index: -1,
  quality: store.get('zs.quality', 'high'),
  resumeAt: 0, // saved position of the restored track, used on the first play
  lyricsOn: false,
  pendingReload: false,
}

const ICON = {
  play: '<svg viewBox="0 0 24 24" class="fill"><path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l12-7.2a1 1 0 0 0 0-1.72l-12-7.2A1 1 0 0 0 7 4.8Z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" class="fill"><rect x="5.5" y="4" width="4.5" height="16" rx="1.4"/><rect x="14" y="4" width="4.5" height="16" rx="1.4"/></svg>',
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const fmt = (s) => {
  if (!Number.isFinite(s) || s < 0) return '0:00'
  s = Math.floor(s)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const current = () => state.queue[state.index] ?? null

let toastTimer
function toast(msg) {
  const t = $('toast')
  t.textContent = msg
  t.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600)
}

// --- search ---------------------------------------------------------------------------------------------------------
let searchSeq = 0
let searchTimer
async function runSearch(q) {
  const seq = ++searchSeq
  const list = $('results')
  q = q.trim()
  if (!q) {
    state.results = []
    list.innerHTML = ''
    $('hint').classList.remove('hidden')
    return
  }
  $('hint').classList.add('hidden')
  list.innerHTML = '<li class="skeleton"></li>'.repeat(6)
  try {
    const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`)
    if (!r.ok) throw new Error(r.status)
    const tracks = await r.json()
    if (seq !== searchSeq) return // a newer search already started
    state.results = tracks
    renderResults()
    tracks.slice(0, 3).forEach(warm) // first songs start instantly when tapped
  } catch {
    if (seq !== searchSeq) return
    list.innerHTML = ''
    $('hint').textContent = 'Recherche impossible. Vérifie ta connexion.'
    $('hint').classList.remove('hidden')
  }
}

function renderResults() {
  const cur = current()?.id
  $('results').innerHTML = state.results.map((t, i) => `
    <li class="track${t.id === cur ? ' current' : ''}" data-i="${i}">
      ${t.thumbnail ? `<img src="${esc(t.thumbnail.replace('=w544-h544', '=w120-h120'))}" loading="lazy" decoding="async" alt="">` : '<i class="ph"></i>'}
      <div class="text"><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></div>
      <time>${t.duration ? fmt(t.duration) : ''}</time><span class="eq"><i></i><i></i><i></i></span>
    </li>`).join('')
  if (!state.results.length) {
    $('hint').textContent = 'Aucun résultat.'
    $('hint').classList.remove('hidden')
  }
}

$('search').addEventListener('input', (e) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => runSearch(e.target.value), 350)
})
$('search-form').addEventListener('submit', (e) => {
  e.preventDefault()
  clearTimeout(searchTimer)
  runSearch($('search').value)
  $('search').blur() // close the keyboard
})
$('results').addEventListener('click', (e) => {
  const row = e.target.closest('.track')
  if (!row) return
  state.queue = state.results.slice()
  playAt(Number(row.dataset.i))
})
$('results').addEventListener('touchstart', (e) => {
  const row = e.target.closest('.track')
  if (row) warm(state.results[Number(row.dataset.i)])
}, { passive: true })

// --- streams --------------------------------------------------------------------------------------------------------
// Resolved stream addresses, so a tap or a track change sets audio.src at once (and inside the tap, which iOS needs
// to allow play()). Without one, /api/audio resolves from the id by itself.
const resolved = new Map()
const key = (t) => `${t.id}:${state.quality}`
const fallbackSrc = (t) => `/api/audio?${new URLSearchParams({ id: t.id, q: state.quality })}`

function warm(t) {
  if (!t || resolved.has(key(t))) return
  const k = key(t)
  resolved.set(k, null)
  fetch(`/api/stream?id=${encodeURIComponent(t.id)}&q=${state.quality}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => { if (j?.src) resolved.set(k, j.src); else resolved.delete(k) })
    .catch(() => resolved.delete(k))
}

// --- playback -------------------------------------------------------------------------------------------------------
function playAt(i, { autoplay = true, at = 0 } = {}) {
  if (i < 0 || i >= state.queue.length) return
  state.index = i
  const t = current()
  audio.src = resolved.get(key(t)) || fallbackSrc(t)
  if (at) audio.addEventListener('loadedmetadata', () => { audio.currentTime = at }, { once: true })
  if (autoplay) audio.play().catch((e) => { if (e.name !== 'AbortError') toast('Lecture impossible pour ce titre.') })
  showTrack(t)
  warm(state.queue[i + 1]) // next song ready before this one ends, even with the screen locked
  saveSession()
}

function next() {
  if (state.index + 1 < state.queue.length) playAt(state.index + 1)
  else { audio.pause(); audio.currentTime = 0 }
}
function prev() {
  if (audio.currentTime > 3 || state.index <= 0) audio.currentTime = 0
  else playAt(state.index - 1)
}
function togglePlay() {
  if (!current()) return
  if (!audio.getAttribute('src')) { playAt(state.index, { at: state.resumeAt }); state.resumeAt = 0; return }
  audio.paused ? audio.play().catch(() => {}) : audio.pause()
}

audio.addEventListener('ended', next)
audio.addEventListener('error', () => {
  if (!current()) return
  toast('Titre indisponible, passage au suivant.')
  setTimeout(next, 800)
})
audio.addEventListener('play', syncPlaying)
audio.addEventListener('pause', () => {
  syncPlaying()
  saveSession()
  if (state.pendingReload) location.reload()
})
audio.addEventListener('timeupdate', onTime)
audio.addEventListener('durationchange', () => { setPosition(); onTime() })
audio.addEventListener('seeked', setPosition)

function syncPlaying() {
  const playing = !audio.paused
  document.body.classList.toggle('playing', playing)
  for (const b of document.querySelectorAll('.play-btn')) {
    b.innerHTML = playing ? ICON.pause : ICON.play
    b.setAttribute('aria-label', playing ? 'Pause' : 'Lecture')
  }
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'
  setPosition()
}

function showTrack(t) {
  $('mini').classList.remove('hidden')
  $('mini-cover').src = t.thumbnail.replace('=w544-h544', '=w120-h120')
  $('mini-title').textContent = t.title
  $('mini-artist').textContent = t.artist
  $('full-cover').src = t.thumbnail
  $('full-bg').style.backgroundImage = `url("${t.thumbnail.replace('=w544-h544', '=w120-h120')}")`
  $('full-title').textContent = t.title
  $('full-artist').textContent = t.artist
  for (const row of document.querySelectorAll('.track')) {
    row.classList.toggle('current', state.results[Number(row.dataset.i)]?.id === t.id)
  }
  setSession(t)
  if (state.lyricsOn) loadLyrics(t)
  else $('lyrics').innerHTML = ''
}

// --- lock screen & Control Center (Media Session) -------------------------------------------------------------------
function setSession(t) {
  if (!('mediaSession' in navigator)) return
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist,
    album: t.album || 'Zsound',
    artwork: [{ src: t.thumbnail, sizes: '544x544', type: 'image/jpeg' }],
  })
}

function setPosition() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return
  const d = audio.duration
  if (!Number.isFinite(d) || d <= 0) return
  try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(audio.currentTime, d), playbackRate: audio.playbackRate }) } catch { /* old iOS */ }
}

if ('mediaSession' in navigator) {
  const on = (action, fn) => { try { navigator.mediaSession.setActionHandler(action, fn) } catch { /* unsupported action */ } }
  on('play', () => (audio.getAttribute('src') ? audio.play() : togglePlay()))
  on('pause', () => audio.pause())
  on('previoustrack', prev)
  on('nexttrack', next)
  on('seekto', (d) => { audio.currentTime = d.seekTime; setPosition() })
  // Without these, iOS shows previous/next instead of ±10 s.
  on('seekbackward', null)
  on('seekforward', null)
}

// --- progress (only drawn while the app is on screen) ---------------------------------------------------------------
let seeking = false
function onTime() {
  if (document.hidden) return
  const d = audio.duration
  const p = Number.isFinite(d) && d > 0 ? audio.currentTime / d : 0
  $('mini-progress').style.transform = `scaleX(${p})`
  if (!$('full').classList.contains('open')) return
  if (!seeking) {
    $('seek').value = Math.round(p * 1000)
    $('seek').style.setProperty('--p', `${p * 100}%`)
  }
  $('t-now').textContent = fmt(audio.currentTime)
  $('t-left').textContent = `-${fmt((Number.isFinite(d) ? d : 0) - audio.currentTime)}`
  if (state.lyricsOn) syncLyrics()
}

$('seek').addEventListener('input', (e) => {
  seeking = true
  const p = e.target.value / 1000
  e.target.style.setProperty('--p', `${p * 100}%`)
  $('t-now').textContent = fmt(p * (audio.duration || 0))
})
$('seek').addEventListener('change', (e) => {
  seeking = false
  if (Number.isFinite(audio.duration)) audio.currentTime = (e.target.value / 1000) * audio.duration
})

// --- lyrics (LRCLIB, called straight from Safari: it allows any origin) --------------------------------------------
const lyricsCache = new Map()
let lines = []
let activeLine = -1

function parseLrc(lrc) {
  const out = []
  for (const row of lrc.split(/\r?\n/)) {
    const text = row.replace(/\[[^\]]*\]/g, '').trim()
    for (const s of row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)) out.push({ time: Number(s[1]) * 60 + Number(s[2]), text })
  }
  return out.sort((a, b) => a.time - b.time)
}

function fetchLyrics(t) {
  if (lyricsCache.has(t.id)) return lyricsCache.get(t.id)
  const p = (async () => {
    const artist = t.artist.split(',')[0].trim()
    const title = t.title.replace(/\s*[([].*?[)\]]\s*/g, ' ').replace(/\s+-\s+.*$/, '').trim()
    let synced = null
    let plain = null
    try {
      const q = new URLSearchParams({ artist_name: artist, track_name: title, ...(t.duration ? { duration: String(t.duration) } : {}) })
      const r = await fetch(`https://lrclib.net/api/get?${q}`)
      if (r.ok) ({ syncedLyrics: synced, plainLyrics: plain } = await r.json())
      if (!synced) {
        const found = await (await fetch(`https://lrclib.net/api/search?${new URLSearchParams({ q: `${artist} ${title}` })}`)).json()
        const near = found.filter((f) => !t.duration || Math.abs(f.duration - t.duration) <= 4)
        synced = near.find((f) => f.syncedLyrics)?.syncedLyrics ?? null
        plain ??= near.find((f) => f.plainLyrics)?.plainLyrics ?? null
      }
    } catch { /* offline or LRCLIB down */ }
    const parsed = synced ? parseLrc(synced).filter((l) => l.text) : []
    return { synced: parsed.length ? parsed : null, plain: plain?.trim() || null }
  })()
  lyricsCache.set(t.id, p)
  return p
}

async function loadLyrics(t) {
  const box = $('lyrics')
  box.className = 'lyrics'
  box.innerHTML = '<p class="empty">Chargement des paroles…</p>'
  lines = []
  activeLine = -1
  const { synced, plain } = await fetchLyrics(t)
  if (current()?.id !== t.id) return
  if (synced) {
    lines = synced
    box.innerHTML = synced.map((l, i) => `<p data-i="${i}">${esc(l.text)}</p>`).join('')
    syncLyrics()
  } else if (plain) {
    box.classList.add('plain')
    box.innerHTML = plain.split(/\n/).map((l) => `<p>${esc(l) || '&nbsp;'}</p>`).join('')
  } else {
    box.innerHTML = '<p class="empty">Pas de paroles pour ce titre.</p>'
  }
}

function syncLyrics() {
  if (!lines.length) return
  const t = audio.currentTime + 0.25
  let i = lines.findIndex((l) => l.time > t) - 1
  if (i === -2) i = lines.length - 1
  if (i === activeLine) return
  const box = $('lyrics')
  box.querySelector('p.on')?.classList.remove('on')
  activeLine = i
  const el = box.querySelector(`p[data-i="${i}"]`)
  if (!el) return
  el.classList.add('on')
  box.scrollTo({ top: el.offsetTop - box.clientHeight * 0.38, behavior: 'smooth' })
}

$('lyrics').addEventListener('click', (e) => {
  const p = e.target.closest('p[data-i]')
  if (p) audio.currentTime = lines[Number(p.dataset.i)].time
})

$('toggle-lyrics').addEventListener('click', () => {
  state.lyricsOn = !state.lyricsOn
  $('toggle-lyrics').classList.toggle('on', state.lyricsOn)
  document.querySelector('.stage').classList.toggle('show-lyrics', state.lyricsOn)
  if (state.lyricsOn && current()) loadLyrics(current())
})

// --- sheets ---------------------------------------------------------------------------------------------------------
function openFull(open) {
  $('full').classList.toggle('open', open)
  $('full').setAttribute('aria-hidden', String(!open))
  if (open) onTime()
}
$('mini-open').addEventListener('click', () => openFull(true))
$('close-full').addEventListener('click', () => openFull(false))
for (const id of ['mini-play', 'play']) $(id).addEventListener('click', togglePlay)
$('mini-next').addEventListener('click', next)
$('next').addEventListener('click', next)
$('prev').addEventListener('click', prev)

function openSettings(open) {
  $('settings').classList.toggle('open', open)
  $('settings-backdrop').classList.toggle('open', open)
  $('settings').setAttribute('aria-hidden', String(!open))
}
$('open-settings').addEventListener('click', () => openSettings(true))
$('settings-backdrop').addEventListener('click', () => openSettings(false))
for (const r of document.querySelectorAll('input[name="quality"]')) {
  r.checked = r.value === state.quality
  r.addEventListener('change', () => {
    state.quality = r.value
    store.set('zs.quality', r.value)
    toast(r.value === 'low' ? 'Économie de données : dès le prochain titre.' : 'Haute qualité : dès le prochain titre.')
  })
}
$('version').textContent = `v${VERSION}`

// --- session: restored on launch and after a self-update ------------------------------------------------------------
function saveSession() {
  if (current()) store.set('zs.session', { queue: state.queue.slice(0, 200), index: state.index, time: audio.currentTime || 0 })
}
window.addEventListener('pagehide', saveSession)

const saved = store.get('zs.session', null)
if (saved?.queue?.length && saved.queue[saved.index]) {
  state.queue = saved.queue
  state.index = saved.index
  state.resumeAt = saved.time // no autoplay: the first tap of play starts here
  showTrack(current())
}
syncPlaying()

// --- background: freeze animations, skip drawing -------------------------------------------------------------------
document.addEventListener('visibilitychange', () => {
  document.documentElement.classList.toggle('bg', document.hidden)
  if (!document.hidden) { onTime(); checkVersion() }
  else saveSession()
})

// --- self-update: reload when a new version is live, never in the middle of a song ----------------------------------
async function checkVersion() {
  try {
    const r = await fetch('/version.json', { cache: 'no-store' })
    const { version } = await r.json()
    if (!version || version === VERSION) return
    saveSession()
    if (audio.paused) location.reload()
    else state.pendingReload = true
  } catch { /* offline */ }
}
checkVersion()
