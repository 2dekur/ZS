// Audius: an open music API made for streaming. Full songs as plain MP3, Range support, no key, no account.
// It is the only audio source: YouTube Music gives titles and covers, never sound.
const API = 'https://api.audius.co/v1'
const APP = 'app_name=web-player'

export const AUDIUS_ID = /^au:[A-Za-z0-9]{3,20}$/
export const streamUrl = (id) => `${API}/tracks/${id.slice(3)}/stream?${APP}`

async function get(path) {
  const res = await fetch(`${API}${path}${path.includes('?') ? '&' : '?'}${APP}`)
  if (!res.ok) throw new Error(`audius HTTP ${res.status}`)
  return (await res.json()).data
}

const playable = (t) => t?.is_streamable && !t.is_stream_gated && !t.is_delete
const toTrack = (t) => ({
  id: `au:${t.id}`,
  title: t.title,
  artist: t.user?.name ?? '',
  duration: t.duration ?? 0,
  thumbnail: t.artwork?.['480x480'] ?? '',
})

// Verified accounts only: anyone can upload, and the rest of the results is full of re-uploads of other people's songs.
const verified = async (q) =>
  ((await get(`/tracks/search?query=${encodeURIComponent(q)}&limit=50`)) ?? []).filter((t) => playable(t) && t.user?.is_verified)

const dedupe = (list) => [...new Map(list.map((t) => [`${t.artist}|${t.title}`, t])).values()]

export const searchTracks = async (q) => dedupe((await verified(q)).map(toTrack)).slice(0, 12)

export async function trending(genre = '') {
  const list = await get(`/tracks/trending?limit=50${genre ? `&genre=${encodeURIComponent(genre)}` : ''}`)
  return (list ?? []).filter(playable).map(toTrack)
}

/** Songs that follow an Audius track: what is trending in its genre. */
export async function related(id) {
  const t = await get(`/tracks/${id.slice(3)}`)
  return (await trending(t?.genre ?? '')).filter((x) => x.id !== id)
}

const norm = (s) => String(s ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[([]\s*(feat|ft|with|avec)\b.*?[)\]]/g, ' ').replace(/\s(feat|ft)\.?\s.*$/, ' ')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** True when an Audius upload is this very song, put up by the artist: not a remix, a cover or a re-upload. */
export function isSameSong(t, { title, artist, duration }) {
  const artists = artist.split(',').map(norm).filter(Boolean)
  const name = norm(title)
  return !!name && norm(t.title) === name && artists.includes(norm(t.user?.name)) &&
    (!duration || Math.abs(t.duration - duration) <= 5)
}

/** The Audius id of a song known by title and artist, or null when the artist did not put it there. */
export async function match(song) {
  const hit = (await verified(`${song.artist.split(',')[0]} ${song.title}`)).find((t) => isSameSong(t, song))
  return hit ? `au:${hit.id}` : null
}
