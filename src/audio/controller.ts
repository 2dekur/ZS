import { getDefaultStore } from 'jotai'
import * as engine from './engine'
import { buildMix, pickSeeds, primaryArtist, interleave, type Profile } from './algo'
import { localDay } from './insights'
import { analyze, edgesOf, soundEnd } from './edges'
import { songKey, once } from './official'
import { actionFor, comboOf } from './keys'
import {
  currentTrackAtom, isPlayingAtom, isBufferingAtom, streamMetaAtom, playTokenAtom, settingsAtom,
  volumeAtom, mutedAtom, repeatAtom, nextAtom, prevAtom, appendContextAtom, pushRecentAtom, showToastAtom,
  contextAtom, upcomingAtom, likedAtom, recentAtom, skipsAtom, recordSkipAtom, navigateAtom,
  recordPlayAtom, sleepAtom, downloadsAtom, nowPlayingOpenAtom, autoMixAtom, playlistsAtom, karaokeAtom, originalContextAtom,
  userQueueAtom, jumpContextAtom, patchTrackAtom, creditSavedAtom, songForClipAtom, clipAtom,
} from '../store/player'
import { langAtom, tr } from '../i18n'
import type { Track } from '../types'

const store = getDefaultStore()
const el = () => engine.current()
const settings = () => store.get(settingsAtom)

let loadedId: string | null = null
let loadedQuality: string | null = null
let recovered: string | null = null
let rerouted: string | null = null // the song already loaded again from its other source
let mixing: string | null = null
let handoffSeconds: number | null = null
let goingBack = false
let preloadTimer: ReturnType<typeof setTimeout> | undefined

// Seconds actually listened to the current track, logged locally for ZS Wrapped and smart playlists.
const listened = { track: null as Track | null, secs: 0, last: 0 }
function commitListen() {
  if (listened.track && listened.secs >= 1) {
    store.set(recordPlayAtom, { ...listened.track, at: Date.now(), secs: Math.round(listened.secs) })
  }
  listened.track = null
  listened.secs = 0
}
function countListen() {
  const t = store.get(currentTrackAtom)
  const now = el().currentTime
  if (!t || listened.track?.id !== t.id) {
    commitListen()
    listened.track = t
    listened.last = now
    return
  }
  const delta = now - listened.last
  if (delta > 0 && delta < 1.5) listened.secs += delta
  listened.last = now
}

function sleepNow() {
  store.set(sleepAtom, { at: null, endOfTrack: false })
  void engine.fadeOutAndPause().then(() => store.set(isPlayingAtom, false))
}

function playSafe() {
  engine.play().catch((e: DOMException) => {
    // NotSupportedError = the source failed to load: onError decides (retry, wait for the network, or skip).
    if (e.name !== 'AbortError' && e.name !== 'NotSupportedError') store.set(isPlayingAtom, false)
  })
}

function nextTrack(): Track | undefined {
  const up = store.get(upcomingAtom)[0]
  return up ?? (store.get(repeatAtom) === 'all' ? store.get(contextAtom).tracks[0] : undefined)
}

export function profile(): Profile {
  const liked = store.get(likedAtom)
  const recent = store.get(recentAtom)
  const skips = store.get(skipsAtom)
  return {
    likedArtists: new Set(liked.map(primaryArtist)),
    knownArtists: new Set([...liked, ...recent].map(primaryArtist)),
    recentIds: new Set(recent.slice(0, 30).map((t) => t.id)),
    skippedTracks: skips.tracks,
    skippedArtists: skips.artists,
  }
}

/** ZS mix around a track: blends its radio with radios from your likes/recents, ranked by the ZS algorithm. */
export async function buildMixFor(seed: Track, limit = 30): Promise<Track[]> {
  const mode = settings().algoMode ?? 'balanced'
  const seeds = pickSeeds(seed, store.get(likedAtom), store.get(recentAtom), mode)
  const radios = await Promise.all([seed, ...seeds].map((s) => window.zsound.radio(s.id).catch(() => [] as Track[])))
  return buildMix(seed, radios, profile(), mode, limit)
}

// Keeps ZS mixes growing and, with autoplay, continues any list when it runs out.
function topUp(): Promise<number> {
  const c = store.get(contextAtom)
  const cur = store.get(currentTrackAtom)
  if (!cur || c.tracks.length - 1 - c.index >= 3) return Promise.resolve(0)
  if (!c.mixSeed && !settings().autoplay) return Promise.resolve(0)
  const key = `${c.name}:${cur.id}`
  if (mixing === key) return Promise.resolve(0)
  mixing = key
  return buildMixFor(cur)
    .then((tracks) => {
      const added = store.set(appendContextAtom, tracks)
      prefetchAhead()
      return added
    })
    .catch(() => 0)
    .finally(() => { if (mixing === key) mixing = null })
}

// Music videos: the song itself plays instead (no intro, no scenes), found by the main process. What comes next is
// swapped ahead of time; a video that is clicked waits for its song a moment.
const songs = new Map<string, Promise<Track | null>>()
const noSong = new Set<string>() // videos without a sure match: they play as they are
function songFor(t: Track): Promise<Track | null> {
  if (t.clip || t.thumbnail.startsWith('zsa://') || store.get(downloadsAtom)[t.id]?.status === 'done') return Promise.resolve(null)
  let p = songs.get(t.id)
  if (!p) {
    p = window.zsound.songOf(t.id)
    songs.set(t.id, p)
    p.catch(() => songs.delete(t.id)) // no network: ask again next time
  }
  return p.then((song) => { if (!song) noSong.add(t.id); return song }, () => null)
}
function useSong(t: Track, song: Track | null) {
  if (!song) return
  const playing = store.get(currentTrackAtom)?.id === t.id
  if (playing && loadedId === t.id && el().currentTime > 10) return // too late for this time
  store.set(songForClipAtom, { id: t.id, song })
  if (playing && loadedId === t.id) loadCurrent({ fresh: false })
}

// The best source of a song: its lossless file when you have it on this PC (no stream is lossless), else the stream.
let files: Track[] = []
const sources = new Map<string, string>() // song id -> what is loaded for it
function soundOf(t: Track): string {
  let id = sources.get(t.id)
  if (!id) {
    const key = songKey(t)
    id = files.find((f) => Math.abs(f.duration - t.duration) <= 5 && songKey(f) === key)?.id ?? t.id
    sources.set(t.id, id)
  }
  return id
}
const readFiles = () => window.zsound.localList().then((list) => { files = list.filter((f) => f.lossless); sources.clear() }).catch(() => {})

function prefetchAhead() {
  // Songs saved by older versions don't say whether they are videos: only the very next one is worth asking about.
  store.get(upcomingAtom).slice(0, 3).forEach((t, i) => { if (t.video || i === 0) void songFor(t).then((song) => useSong(t, song)) })
  for (const t of store.get(upcomingAtom).slice(0, 3)) window.zsound.prefetch(soundOf(t))
  // Load the whole next track once the current one has a head start, then the one after it: skipping is instant, twice.
  const nxt = nextTrack()
  const after = store.get(upcomingAtom)[1]
  clearTimeout(preloadTimer)
  if (nxt) preloadTimer = setTimeout(() => {
    window.zsound.preload(soundOf(nxt))
    if (after) preloadTimer = setTimeout(() => window.zsound.preload(soundOf(after)), 4000)
  }, 600)
}

function updateMediaSession(t: Track) {
  if (!('mediaSession' in navigator)) return
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist,
    album: t.album,
    artwork: t.thumbnail ? [{ src: t.thumbnail, sizes: '544x544', type: 'image/jpeg' }] : [],
  })
}

function broadcast() {
  const t = store.get(currentTrackAtom)
  const e = el()
  window.zsound.nowPlaying(t ? {
    id: t.id, title: t.title, artist: t.artist, thumbnail: t.thumbnail, playing: store.get(isPlayingAtom),
    duration: Number.isFinite(e.duration) ? e.duration : t.duration, position: e.currentTime,
  } : null)
}

function tintFromCover(t: Track) {
  const root = document.documentElement
  if (settings().dynamicColor === false || !t.thumbnail) return root.style.removeProperty('--dyn')
  window.zsound.coverColor(t.thumbnail).then((rgb) => {
    if (rgb && store.get(currentTrackAtom)?.id === t.id) root.style.setProperty('--dyn', rgb.join(' '))
  })
}

// Audio graph setup waits until after the first paint (startup); anything that plays sets it up first.
let warmed = false
function warmEngine() {
  if (warmed) return
  warmed = true
  engine.applySettings(settings())
  engine.prepare()
  engine.setVolume(store.get(volumeAtom), store.get(mutedAtom))
  engine.setSpeed(settings().speed ?? 1)
}

function loadCurrent({ startAt = 0, fresh = true } = {}) {
  warmEngine()
  const t = store.get(currentTrackAtom)
  if (fresh) store.set(clipAtom, null)
  const handoff = handoffSeconds
  handoffSeconds = null
  if (!t) {
    loadedId = null
    store.set(streamMetaAtom, null)
    engine.unload()
    broadcast()
    return
  }
  store.set(streamMetaAtom, null)
  if (t.video && fresh && !noSong.has(t.id)) {
    loadedId = null
    engine.pause()
    store.set(isBufferingAtom, true)
    const late = new Promise<null>((r) => setTimeout(() => r(null), 1500))
    void Promise.race([songFor(t), late]).then((song) => {
      if (store.get(currentTrackAtom)?.id !== t.id || loadedId) return
      if (song) store.set(songForClipAtom, { id: t.id, song })
      else noSong.add(t.id)
      loadCurrent()
      if (!song) void songFor(t).then((s) => useSong(t, s)) // found a moment too late: still in time for the first seconds
    })
    return
  }
  const quality = settings().quality
  const id = store.get(clipAtom) ?? soundOf(t) // what is heard: the song, or its music video
  loadedId = id
  loadedQuality = quality
  store.set(streamMetaAtom, null)
  if (handoff !== null && engine.has(id) && store.get(isPlayingAtom)) {
    // Forward: the next song starts where its sound starts (silent intro skipped). Back: from the top.
    engine.handoff(handoff, id, goingBack ? 0 : edgesOf(id)?.head ?? 0).catch(() => { engine.load(id, quality); playSafe() })
  } else {
    store.set(isBufferingAtom, true)
    engine.load(id, quality, startAt)
    if (store.get(isPlayingAtom)) playSafe()
  }
  // Never show the previous song's quality (a "Lossless" file followed by a stream) while this one's arrives.
  store.set(streamMetaAtom, null)
  window.zsound.streamInfo(id, quality).then((m) => {
    if (loadedId !== id) return
    store.set(streamMetaAtom, m)
    engine.setStreamMeta(id, m)
  })
  updateMediaSession(t)
  tintFromCover(t)
  broadcast()
  prefetchAhead()
  if (fresh) {
    recovered = null
    rerouted = null
    store.set(pushRecentAtom, t)
    // Songs saved by older versions can miss featured artists: take YouTube Music's current list, fix every copy.
    if (!t.thumbnail.startsWith('zsa://')) {
      void window.zsound.trackInfo(t.id).then((info) => {
        if (info?.video && !t.video) void songFor(t).then((song) => useSong(t, song))
        if (!info || info.artist === t.artist) return
        store.set(patchTrackAtom, { id: t.id, patch: { artist: info.artist, artistId: info.artistId, artistIds: info.artistIds } })
        broadcast()
      }).catch(() => {})
    }
    // Song notification (Settings, off by default): only when Zsound is in the background.
    if (settings().trackToast && (document.hidden || !document.hasFocus())) {
      new Notification(t.title, { body: t.artist, icon: t.thumbnail.startsWith('zsa:') ? undefined : t.thumbnail, silent: true })
    }
    void topUp()
  }
}

/** Plays the music video in place of the song, or goes back to the song. Both keep the position when they are about
 *  the same length; a video with extra scenes starts from the top. */
function switchTo(clip: string | null) {
  const t = store.get(currentTrackAtom)
  if (!t || store.get(clipAtom) === clip) return
  store.set(clipAtom, clip)
  const id = clip ?? soundOf(t)
  if (loadedId === id) return // a video without its own song: the same sound
  const { currentTime, duration } = el()
  // The length of the other one is only known once loaded.
  loadCurrent({ fresh: false })
  const next = el()
  next.addEventListener('loadedmetadata', () => {
    if (loadedId === id && Math.abs(next.duration - duration) <= 10) next.currentTime = currentTime
  }, { once: true })
}
export const showClip = (clip: string) => switchTo(clip)
export const hideClip = () => switchTo(null)

export function previous() {
  if (el().currentTime > 3) { el().currentTime = 0; return }
  handoffSeconds = 0 // instant when the previous track is still loaded on a deck
  goingBack = true
  const went = store.set(prevAtom)
  goingBack = false
  handoffSeconds = null
  if (!went) el().currentTime = 0
}

export function next() {
  const cur = store.get(currentTrackAtom)
  if (cur && el().currentTime < 30) store.set(recordSkipAtom, cur)
  handoffSeconds = 0
  if (store.set(nextAtom)) return
  handoffSeconds = null
  void topUp().then((added) => { if (added) store.set(nextAtom) })
}

export function seek(seconds: number) {
  const e = el()
  if (Number.isFinite(e.duration)) e.currentTime = Math.max(0, Math.min(e.duration, seconds))
}

async function onEnded() {
  if (store.get(sleepAtom).endOfTrack) {
    store.set(sleepAtom, { at: null, endOfTrack: false })
    store.set(isPlayingAtom, false)
    return
  }
  if (store.get(repeatAtom) === 'one') {
    el().currentTime = 0
    playSafe()
    return
  }
  handoffSeconds = 0
  if (store.set(nextAtom)) return
  handoffSeconds = null
  if ((await topUp()) && store.set(nextAtom)) return
  store.set(isPlayingAtom, false)
}

// Arms the next track on a free deck 2 s into the song (skip = instant switch), then crossfades into it at the end.
// Smart transitions (edges.ts): a silent outro hands over as soon as the sound ends.
function onTime() {
  const e = el()
  if (store.get(isPlayingAtom)) countListen()
  const sleep = store.get(sleepAtom)
  if (sleep.at && Date.now() >= sleep.at) return sleepNow()
  if (!Number.isFinite(e.duration) || !store.get(isPlayingAtom)) return
  const left = e.duration - e.currentTime
  const fade = Math.min(12, Math.max(0, settings().crossfade ?? 0))
  const cur = store.get(currentTrackAtom)
  const nxt = nextTrack()
  if (!cur || (e.currentTime < 0.5 && left > fade + 12)) return
  const quality = settings().quality
  const heard = store.get(clipAtom) ?? soundOf(cur)
  void analyze(heard, quality).then(() => engine.refreshLevel(heard))
  // Silent outro, even minutes of it: the song is over before its file is. Hand over when the sound really stops.
  const end = soundEnd(edgesOf(heard), e.duration, heard === cur.id && !cur.thumbnail.startsWith('zsa://') ? cur.duration : 0)
  if (!nxt || store.get(repeatAtom) === 'one' || sleep.endOfTrack) {
    if (e.currentTime >= end && left > 0.3) e.currentTime = e.duration // its "ended" does the rest
    return
  }
  const soon = soundOf(nxt)
  if (!engine.has(soon)) {
    void analyze(soon, quality).then(() => engine.refreshLevel(soon))
    engine.arm(soon, quality)
    window.zsound.streamInfo(soon, quality).then((m) => engine.setStreamMeta(soon, m))
    return
  }
  if (end < e.duration && e.currentTime >= end - fade && handoffSeconds === null) {
    handoffSeconds = fade
    if (!store.set(nextAtom)) handoffSeconds = null
    return
  }
  if (fade > 0 && left <= fade && handoffSeconds === null && e.duration > fade * 2) {
    handoffSeconds = fade
    if (!store.set(nextAtom)) handoffSeconds = null
  }
}

function onError() {
  if (!el().currentSrc.startsWith('zsa:') || !loadedId) return
  // First failure on a track: reload it silently where it was (fresh link, ZS Buffer refills).
  if (recovered !== loadedId) {
    recovered = loadedId
    const t = store.get(currentTrackAtom)
    if (t && sources.get(t.id) === loadedId) sources.set(t.id, t.id) // a file that is gone: back to the stream
    loadCurrent({ startAt: el().currentTime, fresh: false })
    return
  }
  // Never skip or resume on our own while the user has paused.
  if (!store.get(isPlayingAtom)) return
  const failed = loadedId
  void window.zsound.online().then((online) => {
    if (!store.get(isPlayingAtom) || loadedId !== failed) return
    if (!online) return jumpToOffline() || waitForNetwork(failed)
    skipUnplayable(failed)
  })
}

// No network: go on with the next song that plays without it (downloaded, or a file on this PC). From your queue it
// moves to the front and the rest stays queued; from the album or playlist it is a plain skip. false: none there.
function jumpToOffline(): boolean {
  const downloads = store.get(downloadsAtom)
  const playable = (t: Track) => t.thumbnail.startsWith('zsa://cover/') || downloads[t.id]?.status === 'done'
  const queue = store.get(userQueueAtom)
  const qi = queue.findIndex(playable)
  const ctx = store.get(contextAtom)
  const ci = ctx.tracks.findIndex((t, i) => i > ctx.index && playable(t))
  if (qi < 0 && ci < 0) return false
  if (!netSaid) store.set(showToastAtom, tr('toast.offlineJump'))
  netSaid = true
  if (qi >= 0) {
    store.set(userQueueAtom, [queue[qi], ...queue.filter((_, i) => i !== qi)])
    store.set(nextAtom)
  } else store.set(jumpContextAtom, ci)
  return true
}

// No network and nothing playable offline: keep wanting to play (spinner), say it once, try again every 5 s and as
// soon as Windows reports the network back. Skipping instead would run through the whole queue in a second and stop.
let netRetry: ReturnType<typeof setTimeout> | undefined
let netSaid = false
function waitForNetwork(failed: string, say: 'toast.waitNet' | 'toast.waitYouTube' = 'toast.waitNet', ms = 5000) {
  if (!netSaid) store.set(showToastAtom, tr(say))
  netSaid = true
  store.set(isBufferingAtom, true)
  clearTimeout(netRetry)
  netRetry = setTimeout(() => retryAfterNetwork(failed), ms)
}
function retryAfterNetwork(failed: string) {
  clearTimeout(netRetry)
  if (!store.get(isPlayingAtom) || loadedId !== failed) return
  recovered = null
  rerouted = null
  loadCurrent({ startAt: el().currentTime, fresh: false })
}
window.addEventListener('online', () => { if (netSaid && loadedId) retryAfterNetwork(loadedId) })

// Online but this song will not play (removed, region-locked): say so and go on to the next one.
let skippedInARow = 0 // songs that would not play since one last did
function skipUnplayable(failed: string) {
  // Every third one in a row: YouTube itself refuses for a while (it does after many requests). Skipping on would run
  // through the whole queue in seconds: wait 15 s and try this song again.
  if (++skippedInARow % 3 === 0) return waitForNetwork(failed, 'toast.waitYouTube', 15_000)
  const t = store.get(currentTrackAtom)
  store.set(showToastAtom, tr('toast.cantPlay', { t: t?.title ?? '' }))
  store.set(isBufferingAtom, false)
  setTimeout(() => {
    if (!store.get(isPlayingAtom) || loadedId !== failed) return
    if (!store.set(nextAtom)) store.set(isPlayingAtom, false)
  }, 800)
}

function focusSearch() {
  store.set(navigateAtom, { kind: 'search' })
  setTimeout(() => document.querySelector<HTMLInputElement>('main input[type=text]')?.focus(), 30)
}

// Shortcuts: the user's own keys (Settings) over the defaults (keys.ts).
function onKey(e: KeyboardEvent) {
  const action = actionFor(comboOf(e), settings().shortcuts)
  if (!action) return
  if (action === 'search') {
    e.preventDefault()
    return focusSearch()
  }
  const target = e.target as HTMLElement
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable) return
  if (action === 'play') store.set(isPlayingAtom, (p) => !p)
  else if (action === 'next') next()
  else if (action === 'previous') previous()
  else if (action === 'volUp') store.set(volumeAtom, (v) => Math.min(1, v + 0.05))
  else if (action === 'volDown') store.set(volumeAtom, (v) => Math.max(0, v - 0.05))
  else if (action === 'forward') seek(el().currentTime + 5)
  else if (action === 'back') seek(el().currentTime - 5)
  else if (action === 'mute') store.set(mutedAtom, (m) => !m)
  else if (action === 'full' && store.get(currentTrackAtom)) store.set(nowPlayingOpenAtom, (o) => !o)
  else return
  e.preventDefault()
}

// 0.0.1/0.0.2 kept one flat queue: turn it into current track + context once.
function migrateLegacyQueue() {
  if (store.get(currentTrackAtom)) return
  try {
    const queue: Track[] = JSON.parse(window.zsound.storeGet('zs.queue') ?? localStorage.getItem('zs.queue') ?? '[]')
    const index = Number(JSON.parse(window.zsound.storeGet('zs.queueIndex') ?? localStorage.getItem('zs.queueIndex') ?? '-1'))
    if (!queue[index]) return
    store.set(contextAtom, { name: '', tracks: queue, index })
    store.set(currentTrackAtom, queue[index])
  } catch { /* nothing to migrate */ }
}

// Taskbar thumbnail buttons: white glyphs drawn once here, shown by the main process (Windows).
function sendThumbarIcons() {
  const draw = (shape: (g: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas')
    c.width = c.height = 32
    const g = c.getContext('2d')!
    g.fillStyle = '#ffffff'
    shape(g)
    return c.toDataURL('image/png')
  }
  const tri = (g: CanvasRenderingContext2D, x1: number, x2: number) => { g.beginPath(); g.moveTo(x1, 7); g.lineTo(x2, 16); g.lineTo(x1, 25); g.closePath(); g.fill() }
  window.zsound.thumbarIcons({
    previous: draw((g) => { g.fillRect(7, 7, 3, 18); tri(g, 25, 11) }),
    play: draw((g) => tri(g, 10, 25)),
    pause: draw((g) => { g.fillRect(9, 7, 5, 18); g.fillRect(18, 7, 5, 18) }),
    next: draw((g) => { tri(g, 7, 21); g.fillRect(22, 7, 3, 18) }),
  })
}

let shuffled: Track[] | null = null
async function smartShuffle() {
  const original = store.get(originalContextAtom)
  if (!original || original === shuffled || !settings().smartShuffle || store.get(contextAtom).mixSeed) return
  shuffled = original
  const seed = original[Math.floor(Math.random() * original.length)]
  const recs = once(await buildMixFor(seed, 20).catch(() => [] as Track[]), original)
  const c = store.get(contextAtom)
  // Still the same shuffled list (not turned off or replaced meanwhile)?
  if (!recs.length || store.get(originalContextAtom) !== original) return
  store.set(contextAtom, { ...c, tracks: [...c.tracks.slice(0, c.index + 1), ...interleave(c.tracks.slice(c.index + 1), recs)] })
}

// Auto downloads: liked songs stay offline as you like them (the main process skips what is already saved).
function autoDownloadLikes() {
  if (!settings().autoDownload) return
  const done = store.get(downloadsAtom)
  const missing = store.get(likedAtom).filter((t) => !done[t.id])
  if (missing.length) window.zsound.download(missing, settings().quality)
}

// Yesterday's automatic ZS Mix downloads go, unless you liked them or put them in a playlist.
export function cleanAutoMixes() {
  const auto = store.get(autoMixAtom)
  if (!auto.ids.length || auto.day === localDay()) return
  const keep = new Set([...store.get(likedAtom), ...store.get(playlistsAtom).flatMap((p) => p.tracks)].map((t) => t.id))
  for (const id of auto.ids) if (!keep.has(id)) window.zsound.removeDownload(id)
  store.set(autoMixAtom, { day: localDay(), ids: [] })
}

let started = false
export function startController() {
  if (started) return
  started = true
  migrateLegacyQueue()
  store.set(creditSavedAtom)

  window.zsound.setLang(store.get(langAtom))
  store.sub(langAtom, () => window.zsound.setLang(store.get(langAtom)))

  store.sub(playTokenAtom, () => loadCurrent())
  store.sub(isPlayingAtom, () => {
    broadcast()
    if (!store.get(isPlayingAtom)) return engine.pause()
    if (!loadedId) loadCurrent()
    else playSafe()
  })
  store.sub(settingsAtom, () => {
    const s = settings()
    engine.applySettings(s)
    engine.setSpeed(s.speed ?? 1)
    if (loadedId && s.quality !== loadedQuality) loadCurrent({ startAt: el().currentTime, fresh: false })
    const t = store.get(currentTrackAtom)
    if (t) tintFromCover(t)
  })
  const syncVolume = () => engine.setVolume(store.get(volumeAtom), store.get(mutedAtom))
  store.sub(volumeAtom, syncVolume)
  store.sub(mutedAtom, syncVolume)
  store.sub(upcomingAtom, prefetchAhead)
  store.sub(karaokeAtom, () => { warmEngine(); engine.setKaraoke(store.get(karaokeAtom)) })
  // Smart shuffle (optional): when a list gets shuffled, recommendations from its own songs are slipped in.
  store.sub(originalContextAtom, () => void smartShuffle())

  engine.events.addEventListener('playing', () => { store.set(isBufferingAtom, false); broadcast() })
  engine.events.addEventListener('waiting', () => store.set(isBufferingAtom, true))
  engine.events.addEventListener('durationchange', broadcast)
  engine.events.addEventListener('timeupdate', onTime)
  engine.events.addEventListener('ended', () => void onEnded())
  engine.events.addEventListener('error', onError)
  engine.events.addEventListener('playing', () => { netSaid = false; skippedInARow = 0; clearTimeout(netRetry) })

  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession
    ms.setActionHandler('play', () => store.set(isPlayingAtom, true))
    ms.setActionHandler('pause', () => store.set(isPlayingAtom, false))
    ms.setActionHandler('nexttrack', next)
    ms.setActionHandler('previoustrack', previous)
    ms.setActionHandler('seekto', (d) => { if (d.seekTime != null) seek(d.seekTime) })
  }
  // YouTube refused this song's file: load it again from its other source, where it was. The player itself would
  // retry the refused one in silence for minutes.
  window.zsound.onRefused((id) => {
    engine.drop(id)
    if (loadedId !== id || rerouted === id) return // once: when every source is refused, onError takes over
    rerouted = id
    loadCurrent({ startAt: el().currentTime, fresh: false })
  })
  window.zsound.onCommand((cmd) => {
    if (cmd === 'toggle') store.set(isPlayingAtom, (p) => !p)
    else if (cmd === 'next') next()
    else if (cmd === 'previous') previous()
    else if (cmd === 'volup') store.set(volumeAtom, (v) => Math.min(1, v + 0.05))
    else if (cmd === 'voldown') store.set(volumeAtom, (v) => Math.max(0, v - 0.05))
  })

  window.addEventListener('beforeunload', commitListen)
  requestIdleCallback(() => void readFiles(), { timeout: 3000 })
  window.zsound.onLocalChanged(() => void readFiles())

  // Offline downloads: initial list, then live progress from the main process.
  window.zsound.downloads().then((list) => {
    store.set(downloadsAtom, (d) => ({ ...Object.fromEntries(list.map((x) => [x.track.id, { status: 'done' as const }])), ...d }))
    cleanAutoMixes()
    autoDownloadLikes()
    store.sub(likedAtom, autoDownloadLikes)
    store.sub(settingsAtom, autoDownloadLikes)
  })
  window.zsound.onDownloadState(({ id, ...s }) => {
    store.set(downloadsAtom, (d) => {
      const next = { ...d }
      if (s.status === 'removed') delete next[id]
      else next[id] = s
      return next
    })
  })
  window.addEventListener('keydown', onKey)
  requestIdleCallback(sendThumbarIcons, { timeout: 2000 })

  // After the first paint: build the audio graph and restore last session paused, already buffering so play is instant.
  requestIdleCallback(() => {
    warmEngine()
    if (store.get(currentTrackAtom) && !loadedId) loadCurrent({ fresh: false })
  }, { timeout: 100 })
}
