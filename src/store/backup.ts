// Library backup: export everything that is yours to one JSON file, merge it back without losing what is already here.
import type { Track, Playlist, FollowedArtist, Settings } from '../types'
import type { Play } from '../audio/insights'

export interface Library { liked: Track[]; playlists: Playlist[]; followed: FollowedArtist[]; plays: Play[]; settings: Settings }

export const toBackup = (lib: Library) => JSON.stringify({ app: 'zsound', version: 1, at: Date.now(), data: lib })

const isStr = (x: unknown): x is string => typeof x === 'string'
const isTrack = (x: any): x is Track => !!x && isStr(x.id) && isStr(x.title) && isStr(x.artist)
const tracks = (x: unknown): Track[] => (Array.isArray(x) ? x.filter(isTrack) : [])
const list = (x: unknown): any[] => (Array.isArray(x) ? x : [])

/** Parses a backup file and merges it into `cur`. Throws on anything that is not a Zsound backup. */
export function mergeBackup(cur: Library, raw: string): { lib: Library; added: number } {
  const b = JSON.parse(raw)
  if (b?.app !== 'zsound' || typeof b.data !== 'object' || !b.data) throw new Error('not a Zsound backup')
  const d = b.data
  let added = 0

  const likedIds = new Set(cur.liked.map((t) => t.id))
  const newLiked = tracks(d.liked).filter((t) => !likedIds.has(t.id) && likedIds.add(t.id))
  added += newLiked.length

  const playlists = cur.playlists.map((p) => ({ ...p, tracks: [...p.tracks] }))
  for (const p of list(d.playlists)) {
    if (!isStr(p?.id) || !isStr(p?.name)) continue
    const mine = playlists.find((x) => x.id === p.id)
    if (!mine) {
      playlists.push({
        id: p.id, name: p.name, tracks: tracks(p.tracks), createdAt: Number(p.createdAt) || Date.now(),
        // Optional extras, only in the shape the app writes them.
        ...(isStr(p.cover) && p.cover.startsWith('data:image/') && p.cover.length < 600_000 ? { cover: p.cover } : {}),
        ...(isStr(p.description) ? { description: p.description.slice(0, 500) } : {}),
        ...(isStr(p.folder) && p.folder.trim() ? { folder: p.folder.trim().slice(0, 60) } : {}),
      })
      added++
      continue
    }
    const ids = new Set(mine.tracks.map((t) => t.id))
    mine.tracks.push(...tracks(p.tracks).filter((t) => !ids.has(t.id) && ids.add(t.id)))
  }

  const followIds = new Set(cur.followed.map((a) => a.id))
  const followed = [...cur.followed, ...list(d.followed).filter((a) => isStr(a?.id) && isStr(a?.name) && !followIds.has(a.id) && followIds.add(a.id))
    .map((a) => ({ id: a.id, name: a.name, thumbnail: isStr(a.thumbnail) ? a.thumbnail : '' }))]

  const playKeys = new Set(cur.plays.map((p) => `${p.id}:${p.at}`))
  const plays = [...cur.plays, ...list(d.plays).filter((p) => isTrack(p) && typeof (p as any).at === 'number' && typeof (p as any).secs === 'number' && !playKeys.has(`${p.id}:${(p as any).at}`))]
    .sort((a, b) => a.at - b.at)
    .slice(-5000)

  // Settings: only keys we know, with the type we expect.
  const settings = { ...cur.settings }
  if (d.settings && typeof d.settings === 'object') {
    for (const [k, v] of Object.entries(d.settings)) {
      const mine = (settings as any)[k]
      if (mine !== undefined && typeof mine === typeof v && Array.isArray(mine) === Array.isArray(v)) (settings as any)[k] = v
    }
  }

  return { lib: { liked: [...newLiked, ...cur.liked], playlists, followed, plays, settings }, added }
}
