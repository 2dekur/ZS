// Zsound mobile: playback engine. One <audio> element reused for every track (iOS keeps it alive when locked),
// the queue, shuffle/repeat, endless radio, lock-screen controls (Media Session) and the self-update check.
// No UI here: app.js listens to the 'zs:*' events.

export const VERSION = '0.0.1' // keep in step with /version.json

export const audio = document.getElementById('audio-player')

export const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* private mode or full */ } },
}

const emit = (name, detail) => window.dispatchEvent(new CustomEvent(`zs:${name}`, { detail }))
export const on = (name, fn) => window.addEventListener(`zs:${name}`, (e) => fn(e.detail))

export const state = {
  queue: [],
  order: null, // the queue before shuffle, to restore it when shuffle goes off
  index: -1,
  source: null, // { title, kind, id } where the queue came from ("Lecture depuis …")
  shuffle: store.get('zs.shuffle', false),
  repeat: store.get('zs.repeat', 'off'), // off | all | one
  quality: store.get('zs.quality', 'high'),
  autoplay: store.get('zs.autoplay', true),
  resumeAt: 0, // position of the track restored at launch, used on the first play
}

export const current = () => state.queue[state.index] ?? null

// --- streams --------------------------------------------------------------------------------------------------------
// Resolved stream addresses, so a tap or a track change sets audio.src at once (and inside the tap, which iOS needs
// to allow play()). Without one, /api/audio resolves from the id by itself.
const resolved = new Map()
const key = (t) => `${t.id}:${state.quality}`
const fallbackSrc = (t) => `/api/audio?${new URLSearchParams({ id: t.id, q: state.quality })}`

export function warm(t) {
  if (!t || resolved.has(key(t))) return
  const k = key(t)
  resolved.set(k, null)
  fetch(`/api/stream?id=${encodeURIComponent(t.id)}&q=${state.quality}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => { if (j?.src) resolved.set(k, j.src); else resolved.delete(k) })
    .catch(() => resolved.delete(k))
}

// --- queue ----------------------------------------------------------------------------------------------------------
function shuffled(list) {
  const a = list.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Plays `tracks` from `index`. With shuffle on, the chosen track comes first and the rest is mixed. */
export function playList(tracks, index = 0, source = null, { shuffle = state.shuffle } = {}) {
  if (!tracks.length) return
  state.source = source
  if (shuffle !== state.shuffle) { state.shuffle = shuffle; store.set('zs.shuffle', shuffle) }
  if (state.shuffle) {
    const pick = tracks[index] ? index : 0
    state.order = tracks.slice()
    state.queue = [tracks[pick], ...shuffled(tracks.filter((_, i) => i !== pick))]
    playAt(0)
  } else {
    state.order = null
    state.queue = tracks.slice()
    playAt(index)
  }
  emit('queue')
}

export function playAt(i, { autoplay = true, at = 0 } = {}) {
  if (i < 0 || i >= state.queue.length) return
  state.index = i
  const t = current()
  audio.src = resolved.get(key(t)) || fallbackSrc(t)
  if (at) audio.addEventListener('loadedmetadata', () => { audio.currentTime = at }, { once: true })
  // A source that fails to load rejects with NotSupportedError: the 'error' listener retries it, no message here.
  if (autoplay) audio.play().catch((e) => { if (e.name !== 'AbortError' && e.name !== 'NotSupportedError') emit('error', 'Lecture impossible pour ce titre.') })
  setSession(t)
  warm(state.queue[i + 1]) // next song ready before this one ends, even with the screen locked
  topUpRadio()
  emit('track', t)
  emit('queue')
  saveSession()
}

export function playNext(t) {
  if (!current()) return playList([t], 0)
  state.queue.splice(state.index + 1, 0, t)
  warm(t)
  emit('queue')
}

export function addToQueue(t) {
  if (!current()) return playList([t], 0)
  state.queue.push(t)
  emit('queue')
}

export function removeAt(i) {
  if (i === state.index || i < 0 || i >= state.queue.length) return
  state.queue.splice(i, 1)
  if (i < state.index) state.index--
  emit('queue')
}

export function next() {
  if (state.index + 1 < state.queue.length) return playAt(state.index + 1)
  if (state.repeat === 'all' && state.queue.length) return playAt(0)
  if (state.autoplay && current()) return topUpRadio(true)
  audio.pause()
  audio.currentTime = 0
}

export function prev() {
  if (audio.currentTime > 3 || state.index <= 0) audio.currentTime = 0
  else playAt(state.index - 1)
}

export function toggle() {
  if (!current()) return
  if (!audio.getAttribute('src')) { playAt(state.index, { at: state.resumeAt }); state.resumeAt = 0; return }
  audio.paused ? audio.play().catch(() => {}) : audio.pause()
}

export function setShuffle(on) {
  state.shuffle = on
  store.set('zs.shuffle', on)
  const cur = current()
  if (on) {
    state.order = state.queue.slice()
    const rest = state.queue.filter((_, i) => i > state.index)
    state.queue = [...state.queue.slice(0, state.index + 1), ...shuffled(rest)]
  } else if (state.order) {
    state.queue = state.order
    state.order = null
    state.index = Math.max(0, state.queue.findIndex((t) => t.id === cur?.id))
  }
  warm(state.queue[state.index + 1])
  emit('queue')
}

export function cycleRepeat() {
  state.repeat = { off: 'all', all: 'one', one: 'off' }[state.repeat]
  store.set('zs.repeat', state.repeat)
  emit('queue')
}

// Endless listening: when the queue runs out, the radio of the last song follows. Fetched two songs ahead, so
// the lock screen never waits on the network.
let radioFor = null
function topUpRadio(playNow = false) {
  const t = current()
  if (!t || !state.autoplay || state.repeat !== 'off') return
  if (!playNow && state.queue.length - state.index > 2) return
  if (radioFor === t.id) return
  radioFor = t.id
  fetch(`/api/radio?id=${encodeURIComponent(t.id)}`)
    .then((r) => (r.ok ? r.json() : []))
    .then((list) => {
      const have = new Set(state.queue.map((x) => x.id))
      const add = list.filter((x) => !have.has(x.id)).slice(0, 25)
      if (!add.length) return
      state.queue.push(...add)
      emit('queue')
      warm(state.queue[state.index + 1])
      if (playNow) playAt(state.index + 1)
    })
    .catch(() => { radioFor = null })
}

/** Starts a song's radio (or an artist radio with `list`, an RDEM… playlist). */
export async function startRadio(t, list = null, title = `Radio ${t.title}`) {
  const r = await fetch(`/api/radio?${new URLSearchParams(list ? { id: t.id, list } : { id: t.id })}`)
  const tracks = r.ok ? await r.json() : []
  playList(list ? tracks : [t, ...tracks], 0, { title, kind: 'radio' }, { shuffle: false })
}

// --- audio events ---------------------------------------------------------------------------------------------------
audio.addEventListener('ended', () => {
  if (state.repeat === 'one') { audio.currentTime = 0; audio.play().catch(() => {}); return }
  next()
})
// YouTube refuses about half of the server's exit IPs, and each new request leaves from another one:
// a few quick fresh tries (~0.3 s each) almost always land on one that works. Reset once sound comes out.
const MAX_TRIES = 5
let tries = { track: null, n: 0 }
audio.addEventListener('playing', () => { tries.n = 0 })
audio.addEventListener('error', () => {
  const t = current()
  if (!t || !audio.getAttribute('src')) return
  if (tries.track !== t) tries = { track: t, n: 0 }
  if (tries.n < MAX_TRIES) {
    tries.n++
    const at = audio.currentTime
    resolved.delete(key(t))
    audio.src = `${fallbackSrc(t)}&try=${tries.n}`
    if (at) audio.addEventListener('loadedmetadata', () => { audio.currentTime = at }, { once: true })
    audio.play().catch(() => {})
    return
  }
  emit('error', 'Titre indisponible, passage au suivant.')
  setTimeout(next, 800)
})
for (const ev of ['play', 'pause']) audio.addEventListener(ev, () => {
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing'
  setPosition()
  emit('playing', !audio.paused)
  if (ev === 'pause') { saveSession(); if (pendingReload) location.reload() }
})
audio.addEventListener('durationchange', setPosition)
audio.addEventListener('seeked', setPosition)

// --- lock screen & Control Center -----------------------------------------------------------------------------------
function setSession(t) {
  if (!('mediaSession' in navigator)) return
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist,
    album: t.album || state.source?.title || 'Zsound',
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
  const handle = (action, fn) => { try { navigator.mediaSession.setActionHandler(action, fn) } catch { /* unsupported */ } }
  handle('play', () => (audio.getAttribute('src') ? audio.play() : toggle()))
  handle('pause', () => audio.pause())
  handle('previoustrack', prev)
  handle('nexttrack', next)
  handle('seekto', (d) => { audio.currentTime = d.seekTime; setPosition() })
  // Without these two, iOS shows previous/next instead of ±10 s.
  handle('seekbackward', null)
  handle('seekforward', null)
}

// --- settings -------------------------------------------------------------------------------------------------------
export function setQuality(q) { state.quality = q; store.set('zs.quality', q) }
export function setAutoplay(v) { state.autoplay = v; store.set('zs.autoplay', v); if (v) topUpRadio() }

// --- session: restored at launch and after a self-update ------------------------------------------------------------
export function saveSession() {
  if (current()) store.set('zs.session', { queue: state.queue.slice(0, 300), index: state.index, time: audio.currentTime || 0, source: state.source })
}
window.addEventListener('pagehide', saveSession)

export function restoreSession() {
  const saved = store.get('zs.session', null)
  if (!saved?.queue?.length || !saved.queue[saved.index]) return
  state.queue = saved.queue
  state.index = saved.index
  state.source = saved.source ?? null
  state.resumeAt = saved.time ?? 0 // no autoplay: the first tap of play starts here
  setSession(current())
  emit('track', current())
  emit('queue')
}

// --- background: freeze animations; self-update ---------------------------------------------------------------------
document.addEventListener('visibilitychange', () => {
  document.documentElement.classList.toggle('bg', document.hidden)
  if (document.hidden) saveSession()
  else checkVersion()
})

// Reload into a new deploy when one is live, never in the middle of a song.
let pendingReload = false
export async function checkVersion() {
  try {
    const { version } = await (await fetch('/version.json', { cache: 'no-store' })).json()
    if (!version || version === VERSION) return
    saveSession()
    if (audio.paused) location.reload()
    else pendingReload = true
  } catch { /* offline */ }
}
