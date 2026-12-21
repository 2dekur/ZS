// Imports a Spotify / Deezer / YouTube playlist or album from its link and matches every track on YouTube Music.
import fs from 'fs'
import path from 'path'
import { search, searchClips, collection, trackInfo, videos, type Track } from './ytmusic'
import { titleOf, sameSong, isTake, once } from '../src/audio/official'

export interface SourceItem { title: string; artist: string; duration: number }
export interface ImportResult { name: string; tracks: Track[]; missed: SourceItem[] }

type Link = { service: 'spotify' | 'deezer'; kind: 'playlist' | 'album'; id: string } | { service: 'youtube'; id: string }

export function parseLink(raw: string): Link | null {
  let u: URL
  try { u = new URL(raw.trim()) } catch { return null }
  const host = u.hostname.replace(/^www\./, '')
  const parts = u.pathname.split('/').filter(Boolean)
  if (host === 'open.spotify.com') {
    const i = parts.findIndex((p) => p === 'playlist' || p === 'album')
    if (i >= 0 && /^\w+$/.test(parts[i + 1] ?? '')) return { service: 'spotify', kind: parts[i] as 'playlist' | 'album', id: parts[i + 1] }
  }
  if (host === 'deezer.com') {
    const i = parts.findIndex((p) => p === 'playlist' || p === 'album')
    if (i >= 0 && /^\d+$/.test(parts[i + 1] ?? '')) return { service: 'deezer', kind: parts[i] as 'playlist' | 'album', id: parts[i + 1] }
  }
  if (host === 'music.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') {
    const list = u.searchParams.get('list')
    if (list && /^[\w-]+$/.test(list)) return { service: 'youtube', id: `VL${list}` }
    if (parts[0] === 'browse' && /^MPRE[\w-]+$/.test(parts[1] ?? '')) return { service: 'youtube', id: parts[1] }
  }
  return null
}

async function spotify(kind: string, id: string): Promise<{ name: string; items: SourceItem[] }> {
  const html = await (await fetch(`https://open.spotify.com/embed/${kind}/${id}`, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text()
  const json = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/)?.[1]
  const entity = json && JSON.parse(json)?.props?.pageProps?.state?.data?.entity
  if (!entity?.trackList) throw new Error('spotify: playlist not found or private')
  return {
    name: entity.name ?? entity.title ?? 'Spotify',
    items: entity.trackList.map((t: any) => ({ title: String(t.title ?? ''), artist: String(t.subtitle ?? '').split(',')[0].trim(), duration: Math.round((t.duration ?? 0) / 1000) })),
  }
}

async function deezer(kind: string, id: string): Promise<{ name: string; items: SourceItem[] }> {
  const j: any = await (await fetch(`https://api.deezer.com/${kind}/${id}`)).json()
  if (j.error) throw new Error(`deezer: ${j.error.message ?? 'not found'}`)
  const data: any[] = [...(j.tracks?.data ?? [])]
  for (let next = j.tracks?.next, n = 0; next && n < 20; n++) {
    const page: any = await (await fetch(next)).json()
    data.push(...(page.data ?? []))
    next = page.next
  }
  return { name: j.title ?? 'Deezer', items: data.map((t) => ({ title: String(t.title ?? ''), artist: String(t.artist?.name ?? ''), duration: Number(t.duration) || 0 })) }
}

const norm = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/feat\.?.*$/, ' ').replace(/[^a-z0-9]+/g, ' ').trim()

// Higher is better: same title words, same artist, duration within a few seconds.
export function score(item: SourceItem, t: Track): number {
  const want = new Set(norm(item.title).split(' ').filter(Boolean))
  const got = norm(t.title).split(' ').filter(Boolean)
  const titleHit = want.size ? got.filter((w) => want.has(w)).length / want.size : 0
  const artistHit = norm(t.artist).includes(norm(item.artist).split(' ')[0] ?? '') ? 1 : 0
  const gap = item.duration && t.duration ? Math.abs(item.duration - t.duration) : 30
  const other = isTake(t.title) !== isTake(item.title) ? 1.5 : 0 // a live or a remix nobody asked for
  return titleHit * 2 + artistHit + (gap <= 3 ? 1.5 : gap <= 10 ? 0.8 : gap > 45 ? -1 : 0) - other
}

async function match(item: SourceItem): Promise<Track | null> {
  const results = (await search(`${item.title} ${item.artist}`).catch(() => [] as Track[])).slice(0, 6)
  if (!results.length) return null
  const best = results.reduce((a, b) => (score(item, b) > score(item, a) ? b : a))
  return score(item, best) >= 2 ? best : null
}

/** The song of a music video among search results. null when unsure: the video plays rather than a wrong song. */
export function pickSong(clip: Track, songs: Track[]): Track | null {
  const gap = (t: Track) => Math.abs(t.duration - clip.duration)
  const fits = songs.filter((t) => !t.video && sameSong(clip, t))
  return fits.length ? fits.reduce((a, b) => (gap(b) < gap(a) ? b : a)) : null
}

// Music video -> its song, kept between sessions: one found once is never searched again. "No song" is asked again after
// 3 days (it may be out by then), a song after 60 (it may be gone).
let songsFile = ''
let songs: Record<string, { song: Track | null; at: number }> = {}
let saving: ReturnType<typeof setTimeout> | undefined
export function initSongs(userData: string) {
  songsFile = path.join(userData, 'songs.json')
  try { songs = JSON.parse(fs.readFileSync(songsFile, 'utf8')) } catch { /* first run */ }
}
function keepSong(id: string, song: Track | null) {
  delete songs[id]
  songs[id] = { song, at: Date.now() }
  const ids = Object.keys(songs)
  for (const k of ids.slice(0, Math.max(0, ids.length - 2000))) delete songs[k]
  if (songsFile) saving ??= setTimeout(() => { saving = undefined; fs.writeFile(songsFile, JSON.stringify(songs), () => {}) }, 2000)
  return song
}

/** The song to play instead of this id, when it is a music video. */
export async function songOf(id: string): Promise<Track | null> {
  const known = Object.hasOwn(songs, id) ? songs[id] : undefined
  if (known && Date.now() - known.at < (known.song ? 60 : 3) * 86_400_000) return known.song
  const seen = videos.get(id)
  const info = seen?.duration ? seen : await trackInfo(id) // home and artist cards carry no length
  if (!info) return null
  if (!info.video) return keepSong(id, null)
  const { core } = titleOf(info)
  const found = await search(`${core} ${info.artist.split(',')[0]}`)
  return found.length ? keepSong(id, pickSong(info, found)) : null
}

/** The music video of a song among search results (best first); one that only shows the cover or the words comes last. */
export function pickClip(song: Track, clips: Track[]): Track | null {
  const fits = clips.filter((c) => sameSong(c, song))
  return fits.find((c) => !/\b(audio|lyrics?|paroles|visuali[sz]er)\b/i.test(c.title)) ?? fits[0] ?? null
}

/** The id of the official music video of a song, if it has one. */
export async function clipOf(id: string): Promise<string | null> {
  const info = await trackInfo(id)
  if (!info) return null
  if (info.video) return id
  return pickClip(info, await searchClips(`${titleOf(info).core} ${info.artist.split(',')[0]}`))?.id ?? null
}

export async function importLink(raw: string, onProgress: (done: number, total: number) => void): Promise<ImportResult> {
  const link = parseLink(raw)
  if (!link) throw new Error('unsupported link')
  if (link.service === 'youtube') {
    const page = await collection(link.id)
    onProgress(page.tracks.length, page.tracks.length)
    return { name: page.title, tracks: once(page.tracks), missed: [] }
  }
  const src = link.service === 'spotify' ? await spotify(link.kind, link.id) : await deezer(link.kind, link.id)
  const out: (Track | null)[] = new Array(src.items.length).fill(null)
  let done = 0
  let cursor = 0
  const worker = async () => {
    while (cursor < src.items.length) {
      const i = cursor++
      out[i] = await match(src.items[i])
      onProgress(++done, src.items.length)
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  return {
    name: src.name,
    tracks: once(out.filter((t): t is Track => t !== null)),
    missed: src.items.filter((_, i) => !out[i]),
  }
}
