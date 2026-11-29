// Self-check for the recommendation algorithm, import matching and LRC parsing: pnpm check:algo
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import path from 'node:path'

// Source files import siblings without extensions (Vite style); let Node find the .ts.
registerHooks({
  resolve(spec, ctx, next) {
    if (/^\.\.?\//.test(spec) && !path.extname(spec)) {
      try { return next(`${spec}.ts`, ctx) } catch { /* fall through */ }
    }
    return next(spec, ctx)
  },
})

const { buildMix, trackKey, primaryArtist } = await import('../src/audio/algo.ts')
const { score, parseLink } = await import('../electron/importer.ts')
const { parseLrc } = await import('../electron/lrclib.ts')

const t = (id: string, title: string, artist: string, duration = 180) => ({ id, title, artist, album: '', duration, thumbnail: '' })
const empty = { likedArtists: new Set<string>(), knownArtists: new Set<string>(), recentIds: new Set<string>(), skippedTracks: {}, skippedArtists: {} }

const seed = t('seed0000000', 'Fille à Papa', 'Vacra')
const radio = [
  t('a1', 'Song A', 'Vacra'), t('a2', 'Song B', 'Vacra'), t('a3', 'Song C', 'Vacra'), t('a4', 'Song D', 'Vacra'),
  t('b1', 'Track 1', 'Oria'), t('b2', 'Track 1 (Slowed)', 'Oria'), t('c1', 'Other', 'ESTL'), t('d1', 'Dup', 'Niska'),
  t('d2', 'Dup (Official Audio)', 'Niska'), t('e1', 'Fille à Papa (Sped Up)', 'Vacra'), t('f1', 'New', 'Unknown Artist'),
]

// Variants and duplicate versions are removed, the seed itself never comes back.
const mix = buildMix(seed, [radio], empty, 'balanced')
assert.ok(!mix.some((x) => /slowed|sped up/i.test(x.title)))
assert.equal(mix.filter((x) => trackKey(x) === trackKey(t('', 'Dup', 'Niska'))).length, 1)
assert.ok(!mix.some((x) => x.id === seed.id))

// The seed artist is capped per mode, and never twice in a row while others are available.
const count = (m: typeof mix) => m.filter((x) => primaryArtist(x) === 'vacra').length
assert.equal(count(buildMix(seed, [radio], empty, 'discover')), 1)
assert.equal(count(buildMix(seed, [radio], empty, 'balanced')), 2)
assert.equal(count(buildMix(seed, [radio], empty, 'style')), 3)
const bal = buildMix(seed, [radio], empty, 'balanced')
for (let i = 1; i < bal.length; i++) {
  if (primaryArtist(bal[i]) === primaryArtist(bal[i - 1])) assert.fail(`same artist twice in a row: ${bal[i].artist}`)
}

// Recently played and twice-skipped tracks are excluded.
const profile = { ...empty, recentIds: new Set(['c1']), skippedTracks: { b1: 2 }, skippedArtists: {} }
const filtered = buildMix(seed, [radio], profile, 'balanced')
assert.ok(!filtered.some((x) => x.id === 'c1' || x.id === 'b1'))

// Discover favours artists the listener has never played; style favours liked artists.
const known = { ...empty, knownArtists: new Set(['oria', 'estl', 'niska', 'vacra']) }
assert.equal(buildMix(seed, [radio], known, 'discover')[0].id, 'f1')
const liked = { ...empty, likedArtists: new Set(['estl']), knownArtists: new Set(['estl']) }
assert.equal(buildMix(seed, [radio], liked, 'style')[0].id, 'c1')

// A track two radios agree on beats one only the second radio has.
const second = [t('f1', 'New', 'Unknown Artist'), t('g1', 'Only here', 'Solo')]
const blended = buildMix(seed, [radio, second], known, 'balanced')
assert.ok(blended.findIndex((x) => x.id === 'f1') < blended.findIndex((x) => x.id === 'g1'))

// Import matching: right title + artist + duration wins over a cover.
const item = { title: 'Housewife', artist: 'Tate McRae', duration: 209 }
assert.ok(score(item, t('x', 'Housewife', 'Tate McRae', 210)) > score(item, t('y', 'Housewife (Cover)', 'Some Singer', 250)))
assert.ok(score(item, t('x', 'Housewife', 'Tate McRae', 210)) >= 2)
assert.deepEqual(parseLink('https://open.spotify.com/intl-fr/playlist/37i9dQZF1DXcBWIGoYBM5M?si=1'), { service: 'spotify', kind: 'playlist', id: '37i9dQZF1DXcBWIGoYBM5M' })
assert.deepEqual(parseLink('https://www.deezer.com/fr/playlist/1109890291'), { service: 'deezer', kind: 'playlist', id: '1109890291' })
assert.deepEqual(parseLink('https://music.youtube.com/playlist?list=RDCLAK5uy_x'), { service: 'youtube', id: 'VLRDCLAK5uy_x' })
assert.equal(parseLink('https://evil.example/playlist/1'), null)

// LRC: multiple timestamps per line, sorted.
assert.deepEqual(parseLrc('[00:24.09] Last night\n[00:10.00][01:00.50] Hook\n[ar:Daft Punk]'), [
  { time: 10, text: 'Hook' }, { time: 24.09, text: 'Last night' }, { time: 60.5, text: 'Hook' },
])

// Insights: stats + smart playlists from the play log.
const { summarize, onRepeat, forgottenFavorites, discoverySeeds, isoWeek, DAY } = await import('../src/audio/insights.ts')
const now = Date.UTC(2026, 10, 26, 20)
const play = (id: string, artist: string, daysAgo: number, secs = 180) => ({ ...t(id, `T${id}`, artist), at: now - daysAgo * DAY, secs })
const log = [
  play('r1', 'Tiakola', 1), play('r1', 'Tiakola', 2), play('r1', 'Tiakola', 3), play('r1', 'Tiakola', 4),
  play('r2', 'Vacra', 1), play('r2', 'Vacra', 2), play('r2', 'Vacra', 5),
  play('o1', 'Oria', 60), play('o1', 'Oria', 61), play('o1', 'Oria', 62),
  play('s1', 'Skip', 1, 5),
]
const sum = summarize(log, now - 30 * DAY)
assert.equal(sum.plays, 7, 'a 5 s skip does not count, 60-day-old plays are outside the window')
assert.equal(sum.minutes, 21)
assert.equal(sum.artists[0].name, 'Tiakola')
assert.deepEqual(onRepeat(log, now).map((x) => x.id), ['r1', 'r2'])
assert.deepEqual(forgottenFavorites(log, [t('lk', 'Liked old', 'Someone')], now).map((x) => x.id), ['lk', 'o1'])
assert.deepEqual(discoverySeeds(log, [], now).map((x) => x.id), ['r1', 'r2'])
const { zsMixSeeds, diffReleases } = await import('../src/audio/insights.ts')
{
  const a = { id: 'UCa', name: 'A', thumbnail: '' }
  const rel = (id: string) => ({ id, title: id, subtitle: '2026', thumbnail: '', artist: a, year: 2026 })
  const first = diffReleases([rel('MPRE1')], [a], {})
  assert.equal(first.fresh.length, 0, 'first check of an artist only records what is already out')
  const second = diffReleases([rel('MPRE2'), rel('MPRE1')], [a], first.seen)
  assert.deepEqual(second.fresh.map((r) => r.id), ['MPRE2'])
  assert.deepEqual(second.seen.UCa, ['MPRE1', 'MPRE2'])
}
assert.deepEqual(zsMixSeeds(log, [t('lk', 'Liked', 'Oria'), t('lk2', 'Liked 2', 'Tiakola')], [t('rc', 'Recent', 'Niska')], now).map((x) => x.id), ['r1', 'r2', 'lk', 'rc'], 'one seed per artist: top artists first, then likes and recents')
{
  // Library backup: merge, never lose what is already here, reject foreign files.
  const { mergeBackup, toBackup } = await import('../src/store/backup.ts')
  const settings = { quality: 'zs', normalize: true, eqEnabled: false, eq: [0, 0, 0, 0, 0], autoplay: true } as any
  const cur = { liked: [t('a', 'A', 'X')], playlists: [{ id: 'p1', name: 'P', tracks: [t('a', 'A', 'X')], createdAt: 1 }], followed: [], plays: [play('a', 'X', 1)], settings }
  const file = toBackup({
    liked: [t('a', 'A', 'X'), t('b', 'B', 'Y')],
    playlists: [{ id: 'p1', name: 'P', tracks: [t('c', 'C', 'Z')], createdAt: 1 }, { id: 'p2', name: 'Q', tracks: [], createdAt: 2 }],
    followed: [{ id: 'UC1', name: 'Y', thumbnail: '' }],
    plays: [play('a', 'X', 1), play('b', 'Y', 2)],
    settings: { ...settings, quality: 'high', normalize: 'yes', evil: 1 },
  })
  const { lib, added } = mergeBackup(cur, file)
  assert.deepEqual(lib.liked.map((x) => x.id), ['b', 'a'])
  assert.deepEqual(lib.playlists.map((p) => [p.id, p.tracks.map((x) => x.id)]), [['p1', ['a', 'c']], ['p2', []]])
  assert.equal(lib.followed.length, 1)
  assert.equal(lib.plays.length, 2, 'the same play is not counted twice')
  assert.equal(lib.settings.quality, 'high')
  assert.equal(lib.settings.normalize, true, 'wrong type is ignored')
  assert.equal((lib.settings as any).evil, undefined, 'unknown keys are ignored')
  assert.equal(added, 2)
  assert.throws(() => mergeBackup(cur, '{"app":"other","data":{}}'))
}
{
  // ZS AI: Whisper segments -> clean synced lines (no credits, no loops, sorted).
  const { toLyricLines } = await import('../src/audio/zsai.ts')
  const lines = toLyricLines([
    { timestamp: [12.4, 15], text: '  Je crois que j’ai une maladie ' },
    { timestamp: [3, 6], text: 'Intro' },
    { timestamp: [15, 18], text: 'Maladie' },
    { timestamp: [18, 20], text: 'Maladie' },
    { timestamp: [20, 22], text: 'Maladie' },
    { timestamp: [22, 24], text: '♪♪' },
    { timestamp: [170, 180], text: 'Sous-titrage ST\' 501' },
    { timestamp: [181, 183], text: 'www.dh.de' },
    { timestamp: [184, 186], text: 'Untertitel im Auftrag des ZDF, 2021' },
    { timestamp: [null as any, null], text: 'no time' },
  ])
  assert.deepEqual(lines.map((l) => [l.time, l.text]), [[3, 'Intro'], [12.4, 'Je crois que j’ai une maladie'], [15, 'Maladie'], [18, 'Maladie']])
}
assert.equal(isoWeek(Date.UTC(2026, 10, 26)), '2026-W48')
assert.equal(isoWeek(Date.UTC(2027, 0, 1)), '2026-W53')

// Offline vault: AES-256-CTR round trip, ciphertext differs from the audio.
const { seal, open } = await import('../electron/vault.ts')
const { randomBytes } = await import('node:crypto')
const key = randomBytes(32)
const audio = randomBytes(100_000)
const sealed = seal(key, audio)
assert.ok(!sealed.subarray(16, 1016).equals(audio.subarray(0, 1000)))
assert.ok(open(key, sealed).equals(audio))

console.log('ZS algo OK')
