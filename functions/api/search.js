import { search, json } from '../_lib/yt.js'

// GET /api/search?q=… : songs only, cached 10 min at the edge.
export async function onRequestGet({ request }) {
  const q = (new URL(request.url).searchParams.get('q') ?? '').trim().slice(0, 200)
  if (!q) return json([])
  try {
    return json(await search(q), 200, 600)
  } catch (e) {
    return json({ error: e.message }, 502)
  }
}
