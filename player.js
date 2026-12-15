// Zsound mobile: playback engine. One <audio> element reused for every track (iOS keeps it alive when locked),
// the queue, shuffle/repeat, endless radio, lock-screen controls (Media Session) and the self-update check.
// No UI here: app.js listens to the 'zs:*' events.

export const VERSION = '0.0.2' // keep in step with /version.json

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
  autoplay: store.get('zs.autoplay', true),
  resumeAt: 0, // position of the track restored at launch, used on the first play
}

export const current = () => state.queue[state.index] ?? null

// --- streams --------------------------------------------------------------------------------------------------------
// Songs found on Audius play from Audius's own address. Any other song goes through /api/audio, which looks for the
// artist's own upload and redirects to it. Either way src is known at once, inside the tap, as iOS needs for play().
const found = new Map() // song id -> its Audius id, or null when the artist did not put it there
const streamOf = (id) => `https://api.audius.co/v1/tracks/${id.slice(3)}/stream?app_name=web-player`
const songOf = (t) => new URLSearchParams({ title: t.title, artist: t.artist, d: t.duration || 0 })
const srcOf = (t) => {
  const id = t.id.startsWith('au:') ? t.id : found.get(t.id)
  return id ? streamOf(id) : `/api/audio?${songOf(t)}`
}

// Past 75 % of a song, find the next one that can play. A missing song would leave a silence, and iOS puts a locked
// app to sleep as soon as it goes silent: next() steps over the ones found missing here.
let preparedFor = null
async function prepareNext() {
  const from = current()
  if (!from || preparedFor === from) return
  preparedFor = from
  for (const t of state.queue.slice(state.index + 1, state.index + 11)) {
    if (t.id.startsWith('au:') || found.get(t.id)) return
    if (found.has(t.id)) continue
    try {
      const r = await fetch(`/api/match?${songOf(t)}`)
      if (!r.ok) return
      const { id } = await r.json()
      found.set(t.id, id)
      if (id) return
    } catch { return } // offline: next() tries the song as it is
  }
  if (current() === from) topUpRadio({ force: true })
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
  audio.src = srcOf(t)
  if (at) audio.addEventListener('loadedmetadata', () => { audio.currentTime = at }, { once: true })
  // A source that fails to load rejects with NotSupportedError: the 'error' listener handles it, no message here.
  if (autoplay) audio.play().catch((e) => { if (e.name !== 'AbortError' && e.name !== 'NotSupportedError') emit('error', 'Lecture impossible pour ce titre.') })
  emit('loading', autoplay)
  setSession(t)
  topUpRadio()
  emit('track', t)
  emit('queue')
  saveSession()
}

export function playNext(t) {
  if (!current()) return playList([t], 0)
  state.queue.splice(state.index + 1, 0, t)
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
  let i = state.index + 1
  while (i < state.queue.length && found.get(state.queue[i].id) === null) i++
  if (i < state.queue.length) return playAt(i)
  if (state.repeat === 'all' && state.queue.length) return playAt(0)
  if (state.autoplay && state.repeat === 'off' && current()) return topUpRadio({ playNow: true })
  stop()
}

function stop() {
  audio.pause()
  audio.currentTime = 0
  showPlaying()
}

export function prev() {
  if (audio.currentTime > 3 || state.index <= 0) audio.currentTime = 0
  else playAt(state.index - 1)
}

export function toggle() {
  if (!current()) return
  if (!audio.getAttribute('src')) { playAt(state.index, { at: state.resumeAt }); state.resumeAt = 0; return }
  if (audio.error) return playAt(state.index) // play after "Flux indisponible": try again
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
let radioLoading = false
let playWhenLoaded = false
function topUpRadio({ playNow = false, force = false } = {}) {
  const t = current()
  if (!t || !state.autoplay || state.repeat !== 'off') return
  if (!playNow && !force && state.queue.length - state.index > 2) return
  if (playNow) playWhenLoaded = true
  if (radioLoading) return // its answer is coming, and starts the music if the song ended meanwhile
  if (radioFor === t.id) { if (playNow) { playWhenLoaded = false; stop() } return }
  radioFor = t.id
  radioLoading = true
  // Only songs that can play: a YouTube Music radio would mostly be silent.
  fetch(t.id.startsWith('au:') ? `/api/radio?id=${encodeURIComponent(t.id)}` : '/api/trending')
    .then((r) => (r.ok ? r.json() : []))
    .then((list) => {
      const have = new Set(state.queue.map((x) => x.id))
      const add = list.filter((x) => !have.has(x.id)).slice(0, 25)
      const first = state.queue.length
      state.queue.push(...add)
      emit('queue')
      if (playWhenLoaded) add.length ? playAt(first) : stop()
    })
    .catch(() => { radioFor = null; if (playWhenLoaded) stop() })
    .finally(() => { radioLoading = false; playWhenLoaded = false })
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
// One unavailable song is skipped, at once: a locked iPhone does not run a delayed next(). Two in a row stop the
// music, or the whole queue would fly past.
let consecutiveErrors = 0
let refreshed = null // the song whose link was already renewed once
audio.addEventListener('playing', () => { consecutiveErrors = 0; emit('loading', false) })
audio.addEventListener('waiting', () => emit('loading', true))
audio.addEventListener('error', () => {
  const t = current()
  if (!t || !audio.getAttribute('src')) return
  // Audius links last 5 minutes: when one dies in the middle of a song, carry on from there with a new one.
  if (audio.currentTime > 1 && refreshed !== t) {
    refreshed = t
    return playAt(state.index, { at: audio.currentTime })
  }
  if (++consecutiveErrors >= 2) {
    consecutiveErrors = 0
    showPlaying()
    return emit('error', 'Flux indisponible')
  }
  emit('error', 'Titre absent d’Audius, passage au suivant')
  next()
})
audio.addEventListener('timeupdate', () => { if (audio.currentTime > audio.duration * 0.75) prepareNext() })

function showPlaying() {
  const playing = !audio.paused && !audio.error
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'
  setPosition()
  emit('playing', playing)
  if (!playing) emit('loading', false)
}
audio.addEventListener('play', showPlaying)
audio.addEventListener('pause', () => {
  // The end of a song also fires 'pause'. The next one is about to start: telling iOS "paused" there, or reloading
  // for an update, ends the music on a locked phone.
  if (audio.ended) return
  showPlaying()
  saveSession()
  if (pendingReload && !document.hidden) location.reload()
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
  handle('play', () => { if (audio.paused) toggle() })
  handle('pause', () => audio.pause())
  handle('previoustrack', prev)
  handle('nexttrack', next)
  handle('seekto', (d) => { audio.currentTime = d.seekTime; setPosition() })
  // Without these two, iOS shows previous/next instead of ±10 s.
  handle('seekbackward', null)
  handle('seekforward', null)
}

// --- settings -------------------------------------------------------------------------------------------------------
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
