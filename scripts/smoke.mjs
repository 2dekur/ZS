// Smoke test against a running server: node scripts/smoke.mjs [http://localhost:8788]
// Search returns songs, stream gives a same-origin src, the audio relay answers a Range request with audio bytes.
import assert from 'node:assert/strict'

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

const s = await (await get(`/api/stream?id=${tracks[0].id}`)).json()
assert.ok(s.src?.startsWith('/api/audio?'), 'stream src is same-origin')

for (const src of [s.src, `/api/audio?id=${tracks[0].id}&q=high`]) {
  const a = await get(src, { headers: { Range: 'bytes=0-1023' } })
  assert.equal(a.status, 206, `range answer for ${src.slice(0, 40)}`)
  assert.match(a.headers.get('content-type') ?? '', /^audio\//)
  assert.match(a.headers.get('content-range') ?? '', /^bytes 0-1023\//)
  assert.equal((await a.arrayBuffer()).byteLength, 1024)
}

const json = async (p) => { const r = await get(p); assert.equal(r.status, 200, p); return r.json() }
assert.ok((await json('/api/home')).length > 0, 'home shelves')
const moods = await json('/api/moods')
assert.ok(moods[0].items.length > 0, 'moods')
assert.ok((await json(`/api/mood?params=${encodeURIComponent(moods[0].items[0].params)}`)).length > 0, 'mood page')
assert.ok((await json(`/api/browse?id=${res.albums[0].id}`)).tracks.length > 0, 'album tracks')
assert.ok((await json(`/api/artist?id=${res.artists[0].id}`)).topSongs.length > 0, 'artist top songs')
assert.ok((await json(`/api/radio?id=${tracks[0].id}`)).length > 0, 'radio')
assert.ok((await json('/api/suggest?q=daft')).length > 0, 'suggestions')

assert.equal((await get('/api/audio?id=xxxxxxxxxxx&u=https%3A%2F%2Fexample.com%2F')).status, 400, 'relay refuses other hosts')
assert.equal((await get('/api/browse?id=..%2Fetc')).status, 400, 'browse id checked')
assert.equal((await get('/api/nope')).status, 404, 'unknown op')
assert.equal((await get('/api/stream?id=bad')).status, 400, 'bad id refused')
console.log(`smoke ok: ${tracks.length} results, first "${tracks[0].title}" — ${tracks[0].artist}, itag ${s.itag}`)
