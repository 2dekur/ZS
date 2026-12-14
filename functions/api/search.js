import { search, searchAll, json } from '../_lib/yt.js'

// GET /api/search?q=… : songs plus top result, artists, albums and playlists, cached 10 min.
export async function onRequestGet({ request }) {
  const q = (new URL(request.url).searchParams.get('q') ?? '').trim().slice(0, 200)
  if (!q) return json({ songs: [], top: null, artists: [], albums: [], playlists: [] })
  const [songs, all] = await Promise.allSettled([search(q), searchAll(q)])
  if (songs.status === 'rejected' && all.status === 'rejected') return json({ error: songs.reason?.message }, 502)
  const rest = all.status === 'fulfilled' ? all.value : { top: null, artists: [], albums: [], playlists: [] }
  return json({ songs: songs.status === 'fulfilled' ? songs.value : [], ...rest }, 200, 600)
}
