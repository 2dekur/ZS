import * as yt from '../_lib/yt.js'
import { AUDIUS_ID, related, trending } from '../_lib/audius.js'

const ID = /^[\w-]{2,80}$/
const PARAMS = /^[\w%=+/-]{4,400}$/
// GET /api/<op>?… : the browse pages. search and audio have their own files, which take precedence.
// Each entry: [validate the query, load, seconds the phone may cache it].
const OPS = {
  home: [() => true, () => yt.home(), 1200],
  moods: [() => true, () => yt.moods(), 21600],
  mood: [(p) => PARAMS.test(p.get('params') ?? ''), (p) => yt.mood(p.get('params')), 1800],
  // Just the picture of a mood tile: the first cover of its page, so the phone does not download the whole page.
  moodcover: [
    (p) => PARAMS.test(p.get('params') ?? ''),
    (p) => yt.mood(p.get('params')).then((s) => ({ url: s.flatMap((x) => [...x.collections, ...x.tracks]).map((x) => x.thumbnail).find(Boolean) ?? null })),
    604800,
  ],
  browse: [(p) => /^(MPRE|VL|OLAK|PL|RD)[\w-]+$/.test(p.get('id') ?? ''), (p) => yt.collection(p.get('id')), 1800],
  artist: [(p) => /^UC[\w-]{10,40}$/.test(p.get('id') ?? ''), (p) => yt.artist(p.get('id')), 1800],
  radio: [
    (p) => AUDIUS_ID.test(p.get('id') ?? '') || yt.VIDEO_ID.test(p.get('id') ?? '') && (!p.get('list') || ID.test(p.get('list'))),
    (p) => (AUDIUS_ID.test(p.get('id')) ? related(p.get('id')) : yt.radio(p.get('id'), p.get('list') || undefined)),
    600,
  ],
  trending: [() => true, () => trending(), 1800],
  suggest: [(p) => (p.get('q') ?? '').trim().length > 0, (p) => yt.suggestions(p.get('q').trim().slice(0, 100)), 3600],
}

export async function onRequestGet({ request, params }) {
  const op = OPS[params.op]
  if (!op) return yt.json({ error: 'not found' }, 404)
  const p = new URL(request.url).searchParams
  if (!op[0](p)) return yt.json({ error: 'bad request' }, 400)
  try {
    return yt.json(await op[1](p), 200, op[2])
  } catch (e) {
    return yt.json({ error: e.message }, 502)
  }
}
