import { search, searchAll, json } from '../_lib/yt.js'
import { searchTracks } from '../_lib/audius.js'

// GET /api/search?q=… : Audius songs (full length), then YouTube Music songs, top result, artists, albums and playlists, cached 10 min.
export async function onRequestGet({ request }) {
  const q = (new URL(request.url).searchParams.get('q') ?? '').trim().slice(0, 200)
  if (!q) return json({ free: [], songs: [], top: null, artists: [], albums: [], playlists: [] })
  const [songs, all, free] = await Promise.allSettled([search(q), searchAll(q), searchTracks(q)])
  if ([songs, all, free].every((x) => x.status === 'rejected')) return json({ error: songs.reason?.message }, 502)
  const rest = all.status === 'fulfilled' ? all.value : { top: null, artists: [], albums: [], playlists: [] }
  return json({ free: free.status === 'fulfilled' ? free.value : [], songs: songs.status === 'fulfilled' ? songs.value : [], ...rest }, 200, 600)
}
