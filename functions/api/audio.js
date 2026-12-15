import { AUDIUS_ID, match, streamUrl } from '../_lib/audius.js'

// GET /api/audio?id=au:…  or  ?title=…&artist=…&d=… : sends the <audio> tag to the MP3 of that song.
// A redirect, not a relay: the phone downloads straight from Audius, which answers Range requests (206) as iOS needs.
export async function onRequestGet({ request }) {
  const p = new URL(request.url).searchParams
  let id = p.get('id') ?? ''
  if (!AUDIUS_ID.test(id)) {
    const song = { title: (p.get('title') ?? '').slice(0, 200), artist: (p.get('artist') ?? '').slice(0, 200), duration: Number(p.get('d')) || 0 }
    if (!song.title || !song.artist) return new Response('bad request', { status: 400 })
    try { id = await match(song) } catch (e) { return new Response(e.message, { status: 502 }) }
    if (!id) return new Response('not on Audius', { status: 404 })
  }
  return new Response(null, { status: 302, headers: { Location: streamUrl(id), 'Cache-Control': 'no-store' } })
}
