// Smoke test against a running server: node scripts/smoke.mjs [http://localhost:8788]
// Search returns songs, and /api/audio leads to MP3 bytes with Range support (206), as Safari on iPhone needs.
import assert from 'node:assert/strict'
import { isSameSong } from '../functions/_lib/audius.js'

// The matcher takes the artist's own upload and nothing else.
const up = (title, name, duration = 234) => ({ title, duration, user: { name } })
const want = { title: 'A Moment Apart', artist: 'ODESZA', duration: 234 }
assert.ok(isSameSong(up('A Moment Apart', 'ODESZA'), want))
assert.ok(isSameSong(up('Get Lucky (feat. Pharrell Williams)', 'Daft Punk', 248), { title: 'Get Lucky', artist: 'Daft Punk, Pharrell Williams', duration: 249 }))
assert.ok(!isSameSong(up('A Moment Apart (Wonky Kong Edit)', 'ODESZA'), want), 'remix refused')
assert.ok(!isSameSong(up('A Moment Apart', 'mp3indir'), want), 're-upload refused')
assert.ok(!isSameSong(up('A Moment Apart', 'ODESZA', 90), want), 'other length refused')

const base = process.argv[2] ?? 'http://localhost:8788'
const get = (p, init) => fetch(base + p, init)

const v = await (await get('/version.json')).json()
assert.match(v.version, /^\d+\.\d+\.\d+$/)

const res = await (await get('/api/search?q=daft%20punk')).json()
const tracks = res.songs
assert.ok(Array.isArray(tracks) && tracks.length > 0, 'search returns songs')
assert.ok(res.albums.length && res.artists.length, 'search returns albums and artists')
assert.match(tracks[0].id, /^[\w-]{11}$/)
assert.ok(tracks[0].title && tracks[0].artist, 'title and artist')

const free = (await (await get('/api/search?q=odesza')).json()).free
assert.ok(free.length > 0, 'Audius songs in search')
const trend = await (await get('/api/trending')).json()
assert.ok(trend.length > 0, 'Audius trending')

const matched = `/api/audio?${new URLSearchParams({ title: 'A Moment Apart', artist: 'ODESZA', d: 234 })}`
for (const src of [matched, ...[free[0], trend[0], trend[1]].map((t) => `/api/audio?id=${t.id}`)]) {
  for (const range of ['bytes=0-1', 'bytes=0-65535']) {
    const a = await get(src, { headers: { Range: range } })
    assert.equal(a.status, 206, `range answer for ${src}`)
    assert.match(a.headers.get('content-type') ?? '', /^audio\//)
    assert.equal((await a.arrayBuffer()).byteLength, range === 'bytes=0-1' ? 2 : 65536)
  }
}

const json = async (p) => { const r = await get(p); assert.equal(r.status, 200, p); return r.json() }
assert.ok((await json('/api/home')).length > 0, 'home shelves')
const moods = await json('/api/moods')
assert.ok(moods[0].items.length > 0, 'moods')
assert.ok((await json(`/api/mood?params=${encodeURIComponent(moods[0].items[0].params)}`)).length > 0, 'mood page')
assert.ok((await json(`/api/browse?id=${res.albums[0].id}`)).tracks.length > 0, 'album tracks')
assert.ok((await json(`/api/artist?id=${res.artists[0].id}`)).topSongs.length > 0, 'artist top songs')
assert.ok((await json(`/api/radio?id=${tracks[0].id}`)).length > 0, 'radio')
assert.ok((await json(`/api/radio?id=${trend[0].id}`)).length > 0, 'Audius radio')
assert.match((await json('/api/match?title=A%20Moment%20Apart&artist=ODESZA&d=234')).id, /^au:/)
assert.equal((await json('/api/match?title=Tchikita&artist=Jul')).id, null)
assert.ok((await json('/api/suggest?q=daft')).length > 0, 'suggestions')

assert.equal((await get('/api/audio?id=au:..%2Fx')).status, 400, 'audio id checked')
assert.equal((await get('/api/audio?title=Tchikita&artist=Jul')).status, 404, 'song not on Audius')
assert.equal((await get('/api/browse?id=..%2Fetc')).status, 400, 'browse id checked')
assert.equal((await get('/api/nope')).status, 404, 'unknown op')
console.log(`smoke ok: ${tracks.length} results, first "${tracks[0].title}" — ${tracks[0].artist}; ${free.length} Audius songs, trending "${trend[0].title}"`)
