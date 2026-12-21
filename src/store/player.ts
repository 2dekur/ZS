import { atom } from 'jotai'
import { atomWithStorage } from 'jotai/utils'
import type { Track, Playlist, Settings, RepeatMode, StreamMeta, View, Shelf, UpdateState, DownloadState, FollowedArtist } from '../types'
import type { Play } from '../audio/insights'
import { tr } from '../i18n'
import { fileStorage } from './storage'
import { primaryArtist, takeOut, putBack } from '../audio/algo'
import { once, credit } from '../audio/official'

const persist = <T,>(key: string, init: T) => atomWithStorage<T>(`zs.${key}`, init, fileStorage, { getOnInit: true })

export const EQ_BANDS = [60, 230, 910, 3600, 14000]
export const EQ_PRESETS = {
  flat: [0, 0, 0, 0, 0],
  bass: [7, 4, 0, 0, 0],
  vocal: [-2, 0, 3, 4, 1],
  treble: [0, 0, 0, 3, 6],
  loudness: [5, 2, -1, 2, 5],
  electronic: [5, 3, -1, 2, 4],
}
export const DEFAULT_SETTINGS: Settings = {
  quality: 'auto', normalize: true, eqEnabled: false, eq: [0, 0, 0, 0, 0], autoplay: true, zsLoudness: true,
  algoMode: 'balanced', crossfade: 0, closeToTray: true, dynamicColor: true, discord: false,
}

export interface PlayContext {
  name: string
  tracks: Track[]
  index: number
  /** Set when the context is a ZS mix built around this track: it keeps growing as it plays. */
  mixSeed?: string
}

// --- persisted ---
export const volumeAtom = persist('volume', 0.8)
export const mutedAtom = persist('muted', false)
export const settingsAtom = persist<Settings>('settings', DEFAULT_SETTINGS)
export const likedAtom = persist<Track[]>('liked', [])
export const playlistsAtom = persist<Playlist[]>('playlists', [])
export const recentAtom = persist<Track[]>('recent', [])
export const currentTrackAtom = persist<Track | null>('current', null)
export const fromQueueAtom = persist('fromQueue', false)
export const contextAtom = persist<PlayContext>('context', { name: '', tracks: [], index: -1 })
export const userQueueAtom = persist<Track[]>('userQueue', [])
export const originalContextAtom = persist<Track[] | null>('originalContext', null)
export const shuffleAtom = persist('shuffle', false)
export const repeatAtom = persist<RepeatMode>('repeat', 'off')
export const panelAtom = persist<'none' | 'queue' | 'lyrics'>('panel', 'none')
export const homeCacheAtom = persist<{ key: string; at: number; shelves: Shelf[] } | null>('homeCache', null)
export const dismissedUpdateAtom = persist<string | null>('dismissedUpdate', null)
export const skipsAtom = persist<{ tracks: Record<string, number>; artists: Record<string, number> }>('skips', { tracks: {}, artists: {} })
/** Local listening log for ZS Wrapped and smart playlists (never leaves the PC). */
export const playsAtom = persist<Play[]>('plays', [])
export const weeklyAtom = persist<{ week: string; tracks: Track[] } | null>('weekly', null)
/** Mix of the moment, built once per day and time of day (session). */
export const momentAtom = atom<{ key: string; tracks: Track[] } | null>(null)
/** Tracks downloaded automatically for today's ZS Mixes (cleaned up the next day unless liked or in a playlist). */
export const autoMixAtom = persist<{ day: number; ids: string[] }>('autoMix', { day: 0, ids: [] })

export const recordPlayAtom = atom(null, (get, set, play: Play) => {
  set(playsAtom, [...get(playsAtom), play].slice(-5000))
})

export const followedAtom = persist<FollowedArtist[]>('followed', [])
/** Release ids already seen per followed artist, so only new ones trigger a notification. */
export const seenReleasesAtom = persist<Record<string, string[]>>('seenReleases', {})

export const toggleFollowAtom = atom(null, (get, set, artist: FollowedArtist) => {
  const list = get(followedAtom)
  const has = list.some((a) => a.id === artist.id)
  set(followedAtom, has ? list.filter((a) => a.id !== artist.id) : [artist, ...list])
  set(showToastAtom, tr(has ? 'fol.unfollowed' : 'fol.followed', { a: artist.name }))
})

// Drag & drop reordering.
const move = <T,>(arr: T[], from: number, to: number) => {
  const a = [...arr]
  const [x] = a.splice(from, 1)
  a.splice(to, 0, x)
  return a
}
export const movePlaylistTrackAtom = atom(null, (get, set, { id, from, to }: { id: string; from: number; to: number }) => {
  set(playlistsAtom, get(playlistsAtom).map((p) => (p.id === id ? { ...p, tracks: move(p.tracks, from, to) } : p)))
})
export const moveQueuedAtom = atom(null, (get, set, { from, to }: { from: number; to: number }) => {
  set(userQueueAtom, move(get(userQueueAtom), from, to))
})
export const moveUpcomingAtom = atom(null, (get, set, { from, to }: { from: number; to: number }) => {
  const c = get(contextAtom)
  if (from <= c.index || to <= c.index) return
  set(contextAtom, { ...c, tracks: move(c.tracks, from, to) })
})

export const nowPlayingOpenAtom = atom(false)
/** The music video playing in place of the current song (full-screen player, "Clip"). The next song is sound again. */
export const clipAtom = atom<string | null>(null)
/** Its picture size as shown now (1080, 720…), 0 while unknown. */
export const clipSizeAtom = atom(0)
/** Karaoke mode (voice turned down): for this listening session only. */
export const karaokeAtom = atom(false)

// --- downloads & sleep timer (session) ---
export const downloadsAtom = atom<Record<string, DownloadState>>({})
export const sleepAtom = atom<{ at: number | null; endOfTrack: boolean }>({ at: null, endOfTrack: false })

// --- app ---
export interface AppInfo { version: string; packaged: boolean; hardwareAcceleration: boolean; hardwareAccelerationPref: boolean }
export const appInfoAtom = atom<AppInfo | null>(null)
export const updateStateAtom = atom<UpdateState>({ status: 'idle' })

// --- session ---
export const isPlayingAtom = atom(false)
export const isBufferingAtom = atom(false)
export const streamMetaAtom = atom<StreamMeta | null>(null)
export const playTokenAtom = atom(0)
export const searchQueryAtom = atom('')
export const searchResultsAtom = atom<Track[]>([])
export const isSearchingAtom = atom(false)
/** The file of "On this PC" whose info is being edited (dialog open while set). */
export const editLocalAtom = atom<Track | null>(null)
export interface MenuTarget {
  track: Track
  playlistId?: string
  index?: number
  /** Starts selecting several songs from this row (song lists only). */
  select?: () => void
  /** The menu acts on these selected songs instead of `track`. `pick`: opens on the playlist choice. */
  many?: { tracks: Track[]; indexes: number[]; pick?: boolean; done: () => void }
}
export const contextMenuAtom = atom<({ x: number; y: number } & MenuTarget) | null>(null)
export const toastAtom = atom<{ msg: string; id: number; undo?: () => void } | null>(null)
const playedAtom = atom<{ track: Track; fromQueue: boolean }[]>([])

/** A liked song also counts for the music video it took the place of. */
export const likedIdsAtom = atom((get) => new Set(get(likedAtom).flatMap((t) => (t.clip ? [t.id, t.clip] : [t.id]))))
/** What plays next, in order: your own queue first, then the rest of the context. */
export const upcomingAtom = atom((get) => {
  const c = get(contextAtom)
  return [...get(userQueueAtom), ...c.tracks.slice(c.index + 1)]
})

export const showToastAtom = atom(null, (_get, set, msg: string, undo?: () => void) => set(toastAtom, { msg, id: Date.now(), undo }))

/** A song's fresh artists, put everywhere it is saved: playing now, history, likes, playlists, queue and the list it
 *  plays from (songs saved by older versions lacked featured artists). Only what holds the song is written. */
export const patchTrackAtom = atom(null, (get, set, { id, patch }: { id: string; patch: Partial<Track> }) => {
  const fix = (t: Track) => (t.id === id ? { ...t, ...patch } : t)
  const has = (list: Track[]) => list.some((t) => t.id === id)
  const cur = get(currentTrackAtom)
  if (cur?.id === id) set(currentTrackAtom, fix(cur))
  for (const a of [recentAtom, likedAtom, userQueueAtom]) if (has(get(a))) set(a, get(a).map(fix))
  if (get(playlistsAtom).some((p) => has(p.tracks))) set(playlistsAtom, get(playlistsAtom).map((p) => (has(p.tracks) ? { ...p, tracks: p.tracks.map(fix) } : p)))
  const c = get(contextAtom)
  if (has(c.tracks)) set(contextAtom, { ...c, tracks: c.tracks.map(fix) })
})

/** Songs saved by older versions: their guests move from the title to the artists, once. Only what changes is written. */
export const creditSavedAtom = atom(null, (get, set) => {
  const all = <T extends Track>(list: T[]) => { const next = list.map(credit); return next.some((t, i) => t !== list[i]) ? next : list }
  for (const a of [likedAtom, recentAtom, userQueueAtom]) if (all(get(a)) !== get(a)) set(a, all(get(a)))
  const plays = all(get(playsAtom))
  if (plays !== get(playsAtom)) set(playsAtom, plays)
  const lists = get(playlistsAtom).map((p) => { const tracks = all(p.tracks); return tracks === p.tracks ? p : { ...p, tracks } })
  if (lists.some((p, i) => p !== get(playlistsAtom)[i])) set(playlistsAtom, lists)
  const c = get(contextAtom)
  if (all(c.tracks) !== c.tracks) set(contextAtom, { ...c, tracks: all(c.tracks) })
  const original = get(originalContextAtom)
  if (original && all(original) !== original) set(originalContextAtom, all(original))
  const cur = get(currentTrackAtom)
  if (cur && credit(cur) !== cur) set(currentTrackAtom, credit(cur))
  const home = get(homeCacheAtom)
  if (home?.shelves.some((s) => all(s.tracks) !== s.tracks)) set(homeCacheAtom, { ...home, shelves: home.shelves.map((s) => ({ ...s, tracks: all(s.tracks) })) })
})

/** Puts the real song in place of its music video, wherever the video is saved. The video's id is kept in `clip`. */
export const songForClipAtom = atom(null, (get, set, { id, song }: { id: string; song: Track }) => {
  set(patchTrackAtom, { id, patch: { albumId: undefined, artistId: undefined, artistIds: undefined, ...song, video: undefined, clip: id } })
  set(playedAtom, get(playedAtom).map((p) => (p.track.id === id ? { ...p, track: { ...song, clip: id } } : p)))
  // The song was already there next to its video: one copy is enough.
  for (const a of [recentAtom, likedAtom]) {
    const list = get(a)
    const one = list.filter((t, i) => list.findIndex((x) => x.id === t.id) === i)
    if (one.length < list.length) set(a, one)
  }
  const c = get(contextAtom)
  const head = c.tracks.slice(0, c.index + 1)
  const rest = once(c.tracks.slice(c.index + 1), [...head, ...get(userQueueAtom)])
  if (head.length + rest.length < c.tracks.length) set(contextAtom, { ...c, tracks: [...head, ...rest] })
})

function shuffled<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

type Getter = <V>(a: import('jotai').Atom<V>) => V
type Setter = (a: any, ...args: any[]) => any

function setCurrent(get: Getter, set: Setter, track: Track, fromQueue: boolean, remember = true) {
  const prev = get(currentTrackAtom)
  if (prev && remember) set(playedAtom, [...get(playedAtom), { track: prev, fromQueue: get(fromQueueAtom) }].slice(-100))
  set(currentTrackAtom, track)
  set(fromQueueAtom, fromQueue)
  set(playTokenAtom, (n: number) => n + 1)
  set(isPlayingAtom, true)
}

// --- playback ---
/** Plays a list in order (album, playlist, liked songs), each song once. Your own queue is kept. */
export const playContextAtom = atom(null, (get, set, p: { tracks: Track[]; index: number; name: string }) => {
  const { name } = p
  const first = p.tracks[p.index]
  if (!first) return
  // The song you clicked stays where it is, its copies go.
  const before = once(p.tracks.slice(0, p.index), [first])
  const tracks = [...before, first, ...once(p.tracks.slice(p.index + 1), [...before, first])]
  const index = before.length
  if (get(shuffleAtom)) {
    set(contextAtom, { name, tracks: [tracks[index], ...shuffled(tracks.filter((_, i) => i !== index))], index: 0 })
    set(originalContextAtom, tracks)
  } else {
    set(contextAtom, { name, tracks, index })
    set(originalContextAtom, null)
  }
  setCurrent(get, set, tracks[index], false)
})

/** Plays one track and builds a ZS mix after it (search results, single cards, radio). */
export const playMixAtom = atom(null, (get, set, track: Track) => {
  set(contextAtom, { name: tr('ctx.mix', { t: track.title }), tracks: [track], index: 0, mixSeed: track.id })
  set(originalContextAtom, null)
  setCurrent(get, set, track, false)
})

export const appendContextAtom = atom(null, (get, set, tracks: Track[]) => {
  const c = get(contextAtom)
  const cur = get(currentTrackAtom)
  const fresh = once(tracks, [...c.tracks, ...get(userQueueAtom), ...(cur ? [cur] : [])])
  if (fresh.length) set(contextAtom, { ...c, tracks: [...c.tracks, ...fresh] })
  return fresh.length
})

export const nextAtom = atom(null, (get, set): boolean => {
  const q = get(userQueueAtom)
  if (q.length) {
    set(userQueueAtom, q.slice(1))
    setCurrent(get, set, q[0], true)
    return true
  }
  const c = get(contextAtom)
  let i = c.index + 1
  if (i >= c.tracks.length) {
    if (get(repeatAtom) !== 'all' || !c.tracks.length) return false
    i = 0
  }
  set(contextAtom, { ...c, index: i })
  setCurrent(get, set, c.tracks[i], false)
  return true
})

export const prevAtom = atom(null, (get, set): boolean => {
  const played = get(playedAtom)
  const last = played[played.length - 1]
  if (!last) return false
  set(playedAtom, played.slice(0, -1))
  const cur = get(currentTrackAtom)
  // A queued track you step back from goes back to the front of your queue.
  if (cur && get(fromQueueAtom)) set(userQueueAtom, [cur, ...get(userQueueAtom)])
  if (!last.fromQueue) {
    const c = get(contextAtom)
    const i = c.tracks.findIndex((t) => t.id === last.track.id)
    if (i >= 0) set(contextAtom, { ...c, index: i })
  }
  setCurrent(get, set, last.track, last.fromQueue, false)
  return true
})

const enqueue = (get: Getter, set: Setter, tracks: Track[], first: boolean) => {
  if (!tracks.length) return
  if (!get(currentTrackAtom)) {
    if (tracks.length === 1) return set(playMixAtom, tracks[0])
    return set(playContextAtom, { tracks, index: 0, name: '' })
  }
  // A song waits once: already in your queue it moves up (play next) or stays (add), and what follows drops its copy.
  const q = get(userQueueAtom)
  tracks = first ? once(tracks) : once(tracks, q)
  if (!tracks.length) return set(showToastAtom, tr('toast.inQueue'))
  set(userQueueAtom, first ? [...tracks, ...once(q, tracks)] : [...q, ...tracks])
  const c = get(contextAtom)
  const rest = once(c.tracks.slice(c.index + 1), tracks)
  if (c.index + 1 + rest.length < c.tracks.length) set(contextAtom, { ...c, tracks: [...c.tracks.slice(0, c.index + 1), ...rest] })
  window.zsound.prefetch(tracks[0].id)
  set(showToastAtom, tracks.length > 1
    ? tr(first ? 'toast.playingNextN' : 'toast.addedQueueN', { n: tracks.length })
    : tr(first ? 'toast.playingNext' : 'toast.addedQueue', { t: tracks[0].title }))
}
export const playNextAtom = atom(null, (get, set, tracks: Track[]) => enqueue(get, set, tracks, true))
export const addToQueueAtom = atom(null, (get, set, tracks: Track[]) => enqueue(get, set, tracks, false))

export const jumpQueueAtom = atom(null, (get, set, i: number) => {
  const q = get(userQueueAtom)
  if (!q[i]) return
  set(userQueueAtom, q.slice(i + 1))
  setCurrent(get, set, q[i], true)
})

export const jumpContextAtom = atom(null, (get, set, pos: number) => {
  const c = get(contextAtom)
  if (!c.tracks[pos]) return
  set(contextAtom, { ...c, index: pos })
  setCurrent(get, set, c.tracks[pos], false)
})

// Every removal below can be undone from its toast for a few seconds. Undo puts the songs back into the list as it is
// by then (the next song may have started), it never restores an old copy over newer changes.
type Undo = (() => void) | undefined
const sayCut = (set: Setter, msg: string, ...undo: Undo[]) => {
  if (undo.some(Boolean)) set(showToastAtom, msg, () => undo.forEach((u) => u?.()))
}
const cutQueue = (get: Getter, set: Setter, gone: (i: number) => boolean): Undo => {
  const { kept, removed } = takeOut<Track>(get(userQueueAtom), (_, i) => gone(i))
  if (!removed.length) return
  set(userQueueAtom, kept)
  return () => set(userQueueAtom, putBack(get(userQueueAtom), removed))
}
const cutUpcoming = (get: Getter, set: Setter, gone: (i: number) => boolean, all = false): Undo => {
  const before = get(contextAtom)
  const original = get(originalContextAtom)
  const { kept, removed } = takeOut<Track>(before.tracks, (_, i) => i > before.index && gone(i))
  if (!removed.length) return
  set(contextAtom, { ...before, tracks: kept, ...(all ? { mixSeed: undefined } : {}) })
  if (all) set(originalContextAtom, null)
  return () => {
    const c = get(contextAtom)
    if (c.name !== before.name || c.tracks[0]?.id !== before.tracks[0]?.id) return // another list plays now
    set(contextAtom, { ...c, tracks: putBack(c.tracks, removed, c.index + 1), mixSeed: before.mixSeed })
    if (all && !get(originalContextAtom)) set(originalContextAtom, original)
  }
}
export const removeQueuedAtom = atom(null, (get, set, i: number) => sayCut(set, tr('toast.queueRemoved'), cutQueue(get, set, (j) => j === i)))
export const removeUpcomingAtom = atom(null, (get, set, pos: number) => sayCut(set, tr('toast.queueRemoved'), cutUpcoming(get, set, (j) => j === pos)))
export const clearQueueAtom = atom(null, (get, set) => sayCut(set, tr('toast.queueCleared'), cutQueue(get, set, () => true)))
/** Everything that was going to play: your queue and the list after it. */
export const clearAllAtom = atom(null, (get, set) => sayCut(set, tr('toast.queueCleared'), cutQueue(get, set, () => true), cutUpcoming(get, set, () => true, true)))

export const toggleShuffleAtom = atom(null, (get, set) => {
  const on = !get(shuffleAtom)
  set(shuffleAtom, on)
  const c = get(contextAtom)
  if (!c.tracks.length) return
  if (on) {
    set(originalContextAtom, c.tracks)
    set(contextAtom, { ...c, tracks: [...c.tracks.slice(0, c.index + 1), ...shuffled(c.tracks.slice(c.index + 1))] })
    return
  }
  const orig = get(originalContextAtom)
  const cur = c.tracks[c.index]
  const j = orig?.findIndex((t) => t.id === cur?.id || t.id === cur?.clip) ?? -1
  if (orig && j >= 0) set(contextAtom, { ...c, tracks: orig, index: j })
  set(originalContextAtom, null)
})

export const cycleRepeatAtom = atom(null, (get, set) => {
  const order: RepeatMode[] = ['off', 'all', 'one']
  set(repeatAtom, order[(order.indexOf(get(repeatAtom)) + 1) % 3])
})

/** A track skipped in its first 30 s counts against it (and a little against its artist) in the ZS mix. */
export const recordSkipAtom = atom(null, (get, set, track: Track) => {
  const s = get(skipsAtom)
  const artist = primaryArtist(track)
  const trim = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).slice(-500))
  set(skipsAtom, {
    tracks: trim({ ...s.tracks, [track.id]: (s.tracks[track.id] ?? 0) + 1 }),
    artists: trim({ ...s.artists, [artist]: (s.artists[artist] ?? 0) + 1 }),
  })
})

// --- library ---
export const setLikedAtom = atom(null, (get, set, { tracks, on }: { tracks: Track[]; on: boolean }) => {
  const liked = get(likedAtom)
  if (on) {
    const seen = new Set(get(likedIdsAtom))
    const fresh = tracks.filter((t) => !seen.has(t.id) && seen.add(t.id))
    set(likedAtom, [...fresh, ...liked])
    return set(showToastAtom, fresh.length > 1 ? tr('toast.likedN', { n: fresh.length }) : tr('toast.liked'))
  }
  const ids = new Set(tracks.map((t) => t.id))
  const { kept, removed } = takeOut(liked, (t) => ids.has(t.id) || ids.has(t.clip ?? ''))
  set(likedAtom, kept)
  set(showToastAtom, removed.length > 1 ? tr('toast.unlikedN', { n: removed.length }) : tr('toast.unliked'), () => {
    const now = get(likedAtom)
    set(likedAtom, putBack(now, removed.filter(([, t]) => !now.some((x) => x.id === t.id))))
  })
})
export const toggleLikeAtom = atom(null, (get, set, track: Track) => set(setLikedAtom, { tracks: [track], on: !get(likedIdsAtom).has(track.id) }))

export const pushRecentAtom = atom(null, (get, set, track: Track) => {
  set(recentAtom, [track, ...once(get(recentAtom), [track])].slice(0, 50))
})

export const createPlaylistAtom = atom(null, (get, set, { name, tracks = [] }: { name: string; tracks?: Track[] }) => {
  const id = `pl_${Date.now().toString(36)}`
  set(playlistsAtom, [...get(playlistsAtom), { id, name: name.trim() || tr('lib.newPlaylist'), tracks: once(tracks), createdAt: Date.now() }])
  return id
})

export const addToPlaylistAtom = atom(null, (get, set, { id, tracks }: { id: string; tracks: Track[] }) => {
  const pl = get(playlistsAtom).find((p) => p.id === id)
  if (!pl) return
  const fresh = once(tracks, pl.tracks)
  if (!fresh.length) return set(showToastAtom, tr('toast.already', { p: pl.name }))
  set(playlistsAtom, get(playlistsAtom).map((p) => (p.id === id ? { ...p, tracks: [...p.tracks, ...fresh] } : p)))
  set(showToastAtom, fresh.length > 1 ? tr('toast.addedPlaylistN', { n: fresh.length, p: pl.name }) : tr('toast.addedPlaylist', { p: pl.name }))
})

export const removeFromPlaylistAtom = atom(null, (get, set, { id, indexes }: { id: string; indexes: number[] }) => {
  const pl = get(playlistsAtom).find((p) => p.id === id)
  if (!pl) return
  const gone = new Set(indexes)
  const { kept, removed } = takeOut(pl.tracks, (_, i) => gone.has(i))
  const write = (fn: (tracks: Track[]) => Track[]) => set(playlistsAtom, get(playlistsAtom).map((p) => (p.id === id ? { ...p, tracks: fn(p.tracks) } : p)))
  write(() => kept)
  set(showToastAtom, removed.length > 1 ? tr('toast.removedPlaylistN', { n: removed.length, p: pl.name }) : tr('toast.removedPlaylist', { p: pl.name }),
    () => write((now) => putBack(now, removed)))
})

/** Cover, description and folder of a playlist (empty string removes it). */
export const updatePlaylistAtom = atom(null, (get, set, { id, patch }: { id: string; patch: Partial<Pick<Playlist, 'cover' | 'description' | 'folder'>> }) => {
  set(playlistsAtom, get(playlistsAtom).map((p) => {
    if (p.id !== id) return p
    const next = { ...p, ...patch }
    for (const k of ['cover', 'description', 'folder'] as const) if (!next[k]?.trim()) delete next[k]
    return next
  }))
})

export const renamePlaylistAtom = atom(null, (get, set, { id, name }: { id: string; name: string }) => {
  if (!name.trim()) return
  set(playlistsAtom, get(playlistsAtom).map((p) => (p.id === id ? { ...p, name: name.trim() } : p)))
})

export const deletePlaylistAtom = atom(null, (get, set, id: string) => {
  const { kept, removed } = takeOut(get(playlistsAtom), (p) => p.id === id)
  if (!removed.length) return
  set(playlistsAtom, kept)
  set(showToastAtom, tr('toast.playlistDeleted', { p: removed[0][1].name }), () => set(playlistsAtom, putBack(get(playlistsAtom), removed)))
})

// --- navigation ---
export const viewAtom = atom<View>({ kind: 'home' })
const navHistoryAtom = atom<View[]>([])
export const canGoBackAtom = atom((get) => get(navHistoryAtom).length > 0)

export const navigateAtom = atom(null, (get, set, view: View) => {
  const cur = get(viewAtom)
  if (JSON.stringify(cur) === JSON.stringify(view)) return
  set(navHistoryAtom, [...get(navHistoryAtom), cur].slice(-50))
  set(viewAtom, view)
})

export const backAtom = atom(null, (get, set) => {
  const h = get(navHistoryAtom)
  if (!h.length) return
  set(viewAtom, h[h.length - 1])
  set(navHistoryAtom, h.slice(0, -1))
})
