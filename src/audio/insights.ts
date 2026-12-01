// Listening insights: ZS Wrapped stats and smart playlists, computed from the local play log. Pure, testable.
import type { Track, Collection, FollowedArtist } from '../types'

export interface Play extends Track { at: number; secs: number }

export const DAY = 86_400_000
/** Day number in local time (changes at local midnight). */
export const localDay = (now = Date.now()) => Math.floor((now - new Date(now).getTimezoneOffset() * 60_000) / DAY)
const COUNTS = (p: Play) => p.secs >= 30 || (p.duration > 0 && p.secs >= p.duration * 0.5)

export const toTrack = ({ at: _at, secs: _secs, ...t }: Play): Track => t

export interface Summary {
  minutes: number
  plays: number
  distinctArtists: number
  artists: { name: string; artistId?: string; thumbnail: string; minutes: number; plays: number }[]
  tracks: { track: Track; plays: number; minutes: number }[]
  topHour: number | null
}

export function summarize(log: Play[], since: number): Summary {
  const plays = log.filter((p) => p.at >= since && COUNTS(p))
  const artists = new Map<string, Summary['artists'][number]>()
  const tracks = new Map<string, Summary['tracks'][number]>()
  const hours = new Array(24).fill(0)
  let secs = 0
  for (const p of plays) {
    secs += p.secs
    hours[new Date(p.at).getHours()] += p.secs
    const name = p.artist.split(',')[0].trim()
    const a = artists.get(name) ?? { name, artistId: p.artistId, thumbnail: p.thumbnail, minutes: 0, plays: 0 }
    a.minutes += p.secs / 60
    a.plays++
    artists.set(name, a)
    const t = tracks.get(p.id) ?? { track: toTrack(p), plays: 0, minutes: 0 }
    t.plays++
    t.minutes += p.secs / 60
    tracks.set(p.id, t)
  }
  const top = Math.max(...hours)
  return {
    minutes: Math.round(secs / 60),
    plays: plays.length,
    distinctArtists: artists.size,
    artists: [...artists.values()].sort((a, b) => b.minutes - a.minutes).slice(0, 10).map((a) => ({ ...a, minutes: Math.round(a.minutes) })),
    tracks: [...tracks.values()].sort((a, b) => b.plays - a.plays || b.minutes - a.minutes).slice(0, 20).map((t) => ({ ...t, minutes: Math.round(t.minutes) })),
    topHour: top > 0 ? hours.indexOf(top) : null,
  }
}

function playCounts(log: Play[], since = 0) {
  const counts = new Map<string, { track: Track; plays: number; last: number }>()
  for (const p of log) {
    if (p.at < since || !COUNTS(p)) continue
    const c = counts.get(p.id) ?? { track: toTrack(p), plays: 0, last: 0 }
    c.plays++
    c.last = Math.max(c.last, p.at)
    counts.set(p.id, c)
  }
  return counts
}

/** "On repeat": what you played at least 3 times in the last 30 days, most played first. */
export function onRepeat(log: Play[], now: number, limit = 30): Track[] {
  return [...playCounts(log, now - 30 * DAY).values()]
    .filter((c) => c.plays >= 3)
    .sort((a, b) => b.plays - a.plays || b.last - a.last)
    .slice(0, limit)
    .map((c) => c.track)
}

export type Moment = 'morning' | 'afternoon' | 'evening' | 'night'
export const momentOf = (hour: number): Moment => (hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 17 ? 'afternoon' : hour >= 17 && hour < 22 ? 'evening' : 'night')

/** "Mix of the moment" base: what you usually play at this time of day (last 60 days; the last 2 weeks count double),
 *  topped up with likes when the history is thin. */
export function momentTracks(log: Play[], liked: Track[], now: number, limit = 20): Track[] {
  const m = momentOf(new Date(now).getHours())
  const score = new Map<string, { track: Track; score: number }>()
  for (const p of log) {
    if (p.at < now - 60 * DAY || !COUNTS(p) || momentOf(new Date(p.at).getHours()) !== m) continue
    const s = score.get(p.id) ?? { track: toTrack(p), score: 0 }
    s.score += p.at >= now - 14 * DAY ? 2 : 1
    score.set(p.id, s)
  }
  const out = [...score.values()].sort((a, b) => b.score - a.score).map((s) => s.track).slice(0, limit)
  for (const t of liked) if (out.length < Math.min(limit, 10) && !out.some((x) => x.id === t.id)) out.push(t)
  return out
}

/** "Forgotten favorites": liked or often-played tracks you haven't played for 30 days. */
export function forgottenFavorites(log: Play[], liked: Track[], now: number, limit = 30): Track[] {
  const all = playCounts(log)
  const recent = new Set(log.filter((p) => p.at >= now - 30 * DAY).map((p) => p.id))
  const pool = new Map<string, { track: Track; score: number }>()
  for (const c of all.values()) if (c.plays >= 3) pool.set(c.track.id, { track: c.track, score: c.plays })
  for (const t of liked) pool.set(t.id, { track: t, score: (pool.get(t.id)?.score ?? 0) + 5 })
  return [...pool.values()]
    .filter((x) => !recent.has(x.track.id))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.track)
}

/** Seeds for "Weekly discoveries": the most played track of each of your 5 top artists of the last 2 weeks. */
export function discoverySeeds(log: Play[], liked: Track[], now: number): Track[] {
  const s = summarize(log, now - 14 * DAY)
  const seeds = s.artists.slice(0, 5).map((a) => s.tracks.find((t) => t.track.artist.split(',')[0].trim() === a.name)?.track).filter((t): t is Track => !!t)
  return seeds.length ? seeds : liked.slice(0, 5)
}

/** ZS Mix seeds: one per top artist of the last 30 days (their most played song), topped up from likes and recents. */
export function zsMixSeeds(log: Play[], liked: Track[], recent: Track[], now: number, count = 6): Track[] {
  const s = summarize(log, now - 30 * DAY)
  const seeds: Track[] = []
  const artists = new Set<string>()
  const add = (t: Track | undefined) => {
    const a = t?.artist.split(',')[0].trim().toLowerCase()
    if (!t || !a || artists.has(a) || seeds.length >= count) return
    artists.add(a)
    seeds.push(t)
  }
  for (const a of s.artists) add(s.tracks.find((x) => x.track.artist.split(',')[0].trim() === a.name)?.track)
  for (const t of [...liked, ...recent]) add(t)
  return seeds
}

export interface Release extends Collection { artist: FollowedArtist; year: number }

/** Returns what is new since last time and the updated "seen" map. An artist's first check only records. */
export function diffReleases(releases: Release[], followed: FollowedArtist[], seen: Record<string, string[]>) {
  const next = { ...seen }
  const fresh: Release[] = []
  for (const a of followed) {
    const mine = releases.filter((r) => r.artist.id === a.id)
    if (!mine.length) continue
    const known = seen[a.id]
    if (known) fresh.push(...mine.filter((r) => !known.includes(r.id)))
    next[a.id] = [...new Set([...(known ?? []), ...mine.map((r) => r.id)])].slice(-300)
  }
  return { fresh, seen: next }
}

export function isoWeek(now: number): string {
  const d = new Date(now)
  const day = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - day + 3)
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4))
  const week = 1 + Math.round(((d.getTime() - firstThursday.getTime()) / DAY - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7)
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}
