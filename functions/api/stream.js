import { resolveStream, json, VIDEO_ID, lastResolveError } from '../_lib/yt.js'

// GET /api/stream?id=…&q=high|low : the same-origin address the <audio> tag plays. The googlevideo link is bound to
// this server's IP, so the phone cannot open it directly: it goes through /api/audio.
export async function onRequestGet({ request }) {
  const p = new URL(request.url).searchParams
  const id = p.get('id') ?? ''
  const q = p.get('q') === 'low' ? 'low' : 'high'
  if (!VIDEO_ID.test(id)) return json({ error: 'bad id' }, 400)
  try {
    const f = await resolveStream(id, q)
    if (!f) return json({ error: 'unplayable', why: lastResolveError }, 404)
    const src = `/api/audio?${new URLSearchParams({ id, q, u: f.url })}`
    return json({ src, mime: f.mime, itag: f.itag })
  } catch (e) {
    return json({ error: e.message }, 502)
  }
}
