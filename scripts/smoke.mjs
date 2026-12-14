// Smoke test against a running server: node scripts/smoke.mjs [http://localhost:8788]
// Search returns songs, stream gives a same-origin src, the audio relay answers a Range request with audio bytes.
import assert from 'node:assert/strict'

const base = process.argv[2] ?? 'http://localhost:8788'
const get = (p, init) => fetch(base + p, init)

const v = await (await get('/version.json')).json()
assert.match(v.version, /^\d+\.\d+\.\d+$/)

const tracks = await (await get('/api/search?q=daft%20punk%20one%20more%20time')).json()
assert.ok(Array.isArray(tracks) && tracks.length > 0, 'search returns songs')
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

assert.equal((await get('/api/audio?id=xxxxxxxxxxx&u=https%3A%2F%2Fexample.com%2F')).status, 400, 'relay refuses other hosts')
assert.equal((await get('/api/stream?id=bad')).status, 400, 'bad id refused')
console.log(`smoke ok: ${tracks.length} results, first "${tracks[0].title}" — ${tracks[0].artist}, itag ${s.itag}`)
