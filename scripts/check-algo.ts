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
const { score, parseLink, pickSong, pickClip } = await import('../electron/importer.ts')
const { isNewer } = await import('../electron/version.ts')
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

{
  // Smart transitions: measured edges. A loud song is untouched; silent intro/outro are found; short fades stay.
  const { edgesFromSamples } = await import('../src/audio/edges.ts')
  const rate = 1000
  const song = (silentHead: number, loud: number, silentTail: number) => {
    const s = new Float32Array((silentHead + loud + silentTail) * rate)
    for (let i = silentHead * rate; i < (silentHead + loud) * rate; i++) s[i] = Math.sin(i / 3) * 0.4
    return s
  }
  assert.deepEqual(edgesFromSamples(song(0, 20, 0), rate), { head: 0, tail: 20, duration: 20 })
  const e = edgesFromSamples(song(2, 20, 6), rate)
  assert.ok(Math.abs(e.head - 1.9) < 0.01 && Math.abs(e.tail - 22.3) < 0.01, JSON.stringify(e))
  assert.equal(edgesFromSamples(song(0, 20, 1), rate).tail, 21, 'a 1 s tail is a fade, not silence: plays to the end')
  assert.equal(edgesFromSamples(song(8, 20, 0), rate).head, 0, 'more than 5 s of intro is on purpose: kept')
  assert.deepEqual(edgesFromSamples(new Float32Array(5 * rate), rate), { head: 0, tail: 5, duration: 5 })
  // A minute of blank at the end is cut, measured or not; a normal song plays to its end.
  const { soundEnd } = await import('../src/audio/edges.ts')
  assert.ok(Math.abs(soundEnd(edgesFromSamples(song(0, 20, 60), rate), 80, 0) - 20.3) < 0.01)
  assert.equal(soundEnd(undefined, 240, 180), 182, 'not measured yet: the official length is the limit')
  assert.equal(soundEnd({ head: 0, tail: 180.4, duration: 180.4 }, 180.4, 180), 180.4)
  assert.equal(soundEnd(undefined, 200, 0), 200)
}

{
  // Smart shuffle: one recommendation after every 4 songs, list order kept, leftovers dropped.
  const { interleave } = await import('../src/audio/algo.ts')
  assert.deepEqual(interleave([1, 2, 3, 4, 5, 6, 7, 8, 9], ['a', 'b', 'c']), [1, 2, 3, 4, 'a', 5, 6, 7, 8, 'b', 9])
  assert.deepEqual(interleave([1, 2], ['a']), [1, 2])
}

{
  // Shortcuts: key press -> action, custom keys win, a taken key moves.
  const { comboOf, actionFor, assign } = await import('../src/audio/keys.ts')
  const press = (key: string, o: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean; code: string }> = {}) => ({ key, code: o.code ?? '', ctrlKey: !!o.ctrlKey, metaKey: false, altKey: !!o.altKey, shiftKey: !!o.shiftKey })
  assert.equal(comboOf(press('ArrowRight', { ctrlKey: true })), 'Ctrl+ArrowRight')
  assert.equal(comboOf(press(' ', { code: 'Space' })), 'Space')
  assert.equal(comboOf(press('Control', { ctrlKey: true })), null)
  assert.equal(actionFor('Ctrl+ArrowRight'), 'next')
  const mine = assign(undefined, 'next', 'N')
  assert.equal(actionFor('N', mine), 'next')
  assert.equal(actionFor('Ctrl+ArrowRight', mine), null)
  const moved = assign(mine, 'mute', 'N')
  assert.equal(actionFor('N', moved), 'mute', 'the key moves to the new action')
  assert.equal(moved.next, '', 'the old action loses it')
}

{
  // Cover colour: the vivid hue wins over a big grey area; black-and-white keeps the ZS blue.
  const { vividColor } = await import('../electron/color.ts')
  const bgra = (pixels: [number, number, number][]) => new Uint8Array(pixels.flatMap(([r, g, b]) => [b, g, r, 255]))
  const grey = Array.from({ length: 200 }, (): [number, number, number] => [120, 118, 115])
  const red = Array.from({ length: 56 }, (): [number, number, number] => [200, 30, 40])
  const [r, g, b] = vividColor(bgra([...grey, ...red]))!
  assert.ok(r > 200 && g < 90 && b < 90, `red cover gives red, got ${r},${g},${b}`)
  assert.equal(vividColor(bgra(grey)), null, 'grey cover keeps the ZS blue')
  assert.equal(vividColor(bgra([...grey, [255, 255, 255], [0, 0, 0]])), null)
}

{
  // Mix of the moment: only plays from the same time of day count; likes top it up.
  const { momentOf, momentTracks } = await import('../src/audio/insights.ts')
  assert.equal(momentOf(8), 'morning')
  assert.equal(momentOf(14), 'afternoon')
  assert.equal(momentOf(20), 'evening')
  assert.equal(momentOf(2), 'night')
  const at = (h: number, daysAgo: number) => { const d = new Date(2026, 10, 30, h); return d.getTime() - daysAgo * 86_400_000 }
  const tr = (id: string) => ({ id, title: id, artist: 'A', album: '', duration: 180, thumbnail: '' })
  const now = at(8, 0)
  const log = [
    { ...tr('m1'), at: at(9, 1), secs: 180 }, { ...tr('m1'), at: at(7, 2), secs: 180 },
    { ...tr('m2'), at: at(10, 40), secs: 180 },
    { ...tr('e1'), at: at(21, 1), secs: 180 }, { ...tr('e1'), at: at(20, 2), secs: 180 }, { ...tr('e1'), at: at(19, 3), secs: 180 },
  ]
  const ids = momentTracks(log, [tr('l1')], now).map((t) => t.id)
  assert.deepEqual(ids, ['m1', 'm2', 'l1'], 'morning plays only, most played first, then a like')
}

{
  // Duplicates on this PC: same song (feat. tag ignored, accents ignored), lengths within 3 s; a remix length is not one.
  const { duplicates } = await import('../src/audio/algo.ts')
  const f = (id: string, title: string, artist: string, duration: number) => ({ id, title, artist, album: '', duration, thumbnail: '' })
  const ids = duplicates([
    f('a', 'Bébé', 'Nino', 180), f('b', 'Bebe (feat. X)', 'Nino', 182), f('c', 'Bébé', 'Nino', 240), f('d', 'Other', 'Nino', 180),
  ]).map((t) => t.id)
  assert.deepEqual(ids, ['a', 'b'])
}

{
  // ZS Guard: bit-exact below -1 dBFS, smooth and never reaching full scale above, monotonic; the curve matches.
  const { guard, guardCurve, GUARD_IN } = await import('../src/audio/guard.ts')
  for (const x of [0, 0.1, -0.5, 0.89, -0.891]) assert.equal(guard(x), x, `identity at ${x}`)
  for (const x of [0.95, 1, 1.15, 2, 10]) assert.ok(guard(x) < 1 && guard(x) > 0.891, `rounded peak at ${x}`)
  let prev = -Infinity
  for (let x = -3; x <= 3; x += 0.001) { const y = guard(x); assert.ok(y >= prev - 1e-12, 'monotonic'); prev = y }
  const c = guardCurve(65537)
  const at = (x: number) => { const u = x * GUARD_IN, p = ((u + 1) / 2) * (c.length - 1), i = Math.floor(p), f = p - i; return c[i] * (1 - f) + c[Math.min(i + 1, c.length - 1)] * f }
  for (const x of [0.123456, -0.5, 0.8]) assert.ok(Math.abs(at(x) - x) < 1e-6, `curve exact at ${x}`)
  assert.ok(Math.abs(at(1.15)) < 1, 'a +1.2 dB peak stays under full scale')
}

{
  // Synced lyrics: the line at a heard time (binary search), and the words lit in it.
  const { lineAt, litCount, WORD_LEAD } = await import('../src/audio/lyricsync.ts')
  const lines = [{ time: 1 }, { time: 4 }, { time: 7.5 }]
  assert.equal(lineAt(lines, 0.5), -1, 'before the first line')
  assert.equal(lineAt(lines, 1), 0)
  assert.equal(lineAt(lines, 3.99), 0)
  assert.equal(lineAt(lines, 4), 1)
  assert.equal(lineAt(lines, 99), 2)
  assert.equal(lineAt([], 3), -1)
  const words = [{ t: 2 }, { t: 2.4 }, { t: 3 }]
  assert.equal(litCount([], 1.9, 2, 4, words), 0)
  assert.equal(litCount([], 2.4 - WORD_LEAD, 2, 4, words), 2, 'a word lights as it is sung')
  assert.equal(litCount([], 10, 2, 4, words), 3)
  const parts = 'un deux trois'.split(/(\s+)/)
  assert.equal(litCount(parts, 0, 2, 6), 0, 'nothing before the line')
  assert.equal(litCount(parts, 99, 2, 6), parts.length, 'all lit at the end')
  const mid = litCount(parts, 2.6, 2, 6)
  assert.ok(mid > 0 && mid < parts.length, 'part of the line in the middle')
}

{
  // EBU R128: a 1 kHz sine at amplitude 0.1 on both channels reads -20 LUFS (at 16 and 48 kHz); silence is gated out.
  const { measure, gainFor } = await import('../src/audio/r128.ts')
  const sine = (rate: number, secs: number, amp: number) => Float32Array.from({ length: rate * secs }, (_, i) => amp * Math.sin((2 * Math.PI * 1000 * i) / rate))
  for (const rate of [16000, 48000]) {
    const s = sine(rate, 5, 0.1)
    const m = measure([s, s], rate)!
    assert.ok(Math.abs(m.lufs + 20) < 0.3, `-20 LUFS at ${rate} Hz, got ${m.lufs.toFixed(2)}`)
    assert.ok(Math.abs(m.peakDb + 20) < 0.1)
  }
  const tone = sine(16000, 5, 0.1)
  const withSilence = new Float32Array(tone.length * 2)
  withSilence.set(tone)
  const g = measure([withSilence, withSilence], 16000)!
  assert.ok(Math.abs(g.lufs + 20) < 0.3, 'silence does not lower the loudness')
  assert.equal(measure([new Float32Array(16000 * 3)], 16000), null, 'pure silence: no value')
  assert.ok(Math.abs(20 * Math.log10(gainFor({ lufs: -8, peakDb: 0 })) + 6) < 1e-9, 'a -8 LUFS rap master goes down 6 dB')
  assert.ok(Math.abs(20 * Math.log10(gainFor({ lufs: -30, peakDb: -20 })) - 6) < 1e-9, 'quiet song: at most +6 dB')
  assert.ok(Math.abs(20 * Math.log10(gainFor({ lufs: -18, peakDb: -2 })) - 1) < 1e-9, 'never past 1 dB under the peak')
}

{
  // Featured artists without a page link are kept ("Leto et OG Plugging"); album and duration are not artists.
  const { bylineArtists } = await import('../electron/ytmusic.ts')
  const link = (text: string, id: string, type = 'MUSIC_PAGE_TYPE_ARTIST') => ({ text, navigationEndpoint: { browseEndpoint: { browseId: id, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: type } } } } })
  const plain = (text: string) => ({ text })
  const flash = bylineArtists([link('Leto', 'UCleto'), plain(' et '), plain('OG Plugging'), plain(' • '), link('Rue André Bréchet', 'MPREb', 'MUSIC_PAGE_TYPE_ALBUM'), plain(' • '), plain('2:59')])
  assert.deepEqual(flash, { names: ['Leto', 'OG Plugging'], ids: ['UCleto', ''] })
  const three = bylineArtists([plain('Chanson'), plain(' • '), link('A', 'UCa'), plain(', '), link('B', 'UCb'), plain(' & '), plain('C'), plain(' • '), plain('3:01')])
  assert.deepEqual(three.names, ['A', 'B', 'C'], 'the segment around the artists only')
  assert.deepEqual(bylineArtists([link('Tyler, The Creator', 'UCt')]).names, ['Tyler, The Creator'], 'a linked name is never split')
  assert.deepEqual(bylineArtists([plain('Some text')]).names, [], 'no artist link: caller falls back')
}

{
  // Auto quality: the best on a fast link (and before any measure), lighter tiers as the link slows down.
  const { autoTier } = await import('../electron/zsquality.ts')
  assert.equal(autoTier(null), 'zs')
  assert.equal(autoTier(20000), 'zs')
  assert.equal(autoTier(800), 'zs')
  assert.equal(autoTier(500), 'normal')
  assert.equal(autoTier(120), 'low')
}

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
  const extras = mergeBackup(cur, toBackup({
    ...cur,
    playlists: [
      { id: 'p9', name: 'Chill', tracks: [], createdAt: 3, cover: 'data:image/jpeg;base64,AAAA', description: 'soir', folder: ' Moods ' } as any,
      { id: 'p8', name: 'Bad', tracks: [], createdAt: 4, cover: 'javascript:alert(1)', folder: '' } as any,
    ],
  })).lib.playlists
  assert.deepEqual([extras.find((p) => p.id === 'p9')?.cover, extras.find((p) => p.id === 'p9')?.folder, extras.find((p) => p.id === 'p9')?.description], ['data:image/jpeg;base64,AAAA', 'Moods', 'soir'])
  assert.equal(extras.find((p) => p.id === 'p8')?.cover, undefined, 'only image data URLs are kept as covers')
}
{
  // ZS AI: Whisper segments -> clean synced lines (no credits, no loops, sorted).
  const { toLyricLines, collapseRepeats } = await import('../src/audio/zsai.ts')
  assert.equal(collapseRepeats('vam-o, vam-o, vam-o, vam-o, vam-o, vi Vamo, vamo, fuma'), 'vam-o, vam-o, vi Vamo, vamo, fuma')
  assert.equal(collapseRepeats('Vam, vam, vam, vam, vam, vam'), 'Vam, vam')
  assert.equal(collapseRepeats('sag was los du sieb sag was los du sieb sag was los du sieb'), 'sag was los du sieb sag was los du sieb')
  assert.equal(collapseRepeats('Maladie, maladie, je crois'), 'Maladie, maladie, je crois', 'twice is a real chorus: kept')
  // Word-level chunks (Whisper with word timestamps): grouped into lines at pauses, junk lines dropped,
  // a word looping 3+ times in a row cut to 2.
  const w = (t: number, text: string, e = t + 0.25): { timestamp: [number, number | null]; text: string } => ({ timestamp: [t, e], text: ` ${text}` })
  const lines = toLyricLines([
    w(3, 'Intro'),
    w(12.4, 'Je'), w(12.7, 'crois'), w(12.9, 'que'), w(13.1, 'j’ai'), w(13.4, 'une'), w(13.7, 'maladie'),
    w(15, 'Maladie'), w(18, 'Maladie'), w(20, 'Maladie'),
    w(22, '♪♪'),
    w(181, 'www.dh.de'),
    { timestamp: [null as any, null], text: 'no time' },
  ])
  assert.deepEqual(lines.map((l) => [l.time, l.text]), [[3, 'Intro'], [12.4, 'Je crois que j’ai une maladie'], [15, 'Maladie']])
  assert.deepEqual(lines[1].words?.map((x) => x.t), [12.4, 12.7, 12.9, 13.1, 13.4, 13.7])
}
{
  // ZS AI sync: real lyrics (Genius) aligned on Whisper's heard words, misspellings tolerated, gaps interpolated.
  const { alignLyrics } = await import('../src/audio/zsai.ts')
  const w = (t: number, text: string): { timestamp: [number, number | null]; text: string } => ({ timestamp: [t, t + 0.25], text: ` ${text}` })
  const heard = [
    w(10, 'Was'), w(10.3, 'ist'), w(10.6, 'los'), w(10.9, 'du'), w(11.2, 'siebisch'),
    w(13, 'Dich'), w(13.3, 'jo'), w(13.6, 'wie'), w(14, 'kokust'),
    w(16, 'Sag'), w(16.3, 'mir'), w(16.6, 'was'), w(16.9, 'los'), w(17.2, 'du'), w(17.5, 'siebisch'),
  ]
  const synced = alignLyrics('Was ist los, du Sibbi?\nJayo wie Kokosnusscreme\nSag mir, was los, du Sibbi?', heard)!
  assert.ok(synced, 'enough words match')
  assert.deepEqual(synced.map((l) => l.text), ['Was ist los, du Sibbi?', 'Jayo wie Kokosnusscreme', 'Sag mir, was los, du Sibbi?'])
  assert.equal(synced[0].time, 10)
  assert.ok(Math.abs(synced[1].time - 12.7) < 0.01, 'unheard first word placed between its neighbours')
  assert.equal(synced[2].time, 16)
  assert.equal(synced[1].words?.[1].t, 13.6, 'heard word keeps its exact time')
  assert.equal(alignLyrics('Completely different words here now\nNothing alike at all', heard), null, 'too few matches: stays unsynced')

  // Genius: lyric containers minus their headers, [Section] tags dropped, entities decoded; the right hit picked.
  const { parseGeniusLyrics, pickHit } = await import('../electron/genius.ts')
  const html = '<div data-lyrics-container="true" class="x"><div data-exclude-from-selection="true"><span>3 Contributors</span><div>WAS LOS Lyrics</div></div>[Hook]<br/>Was ist los, du Sibbi?<br/><a href="#"><span>Jayo wie Kokosnusscreme</span></a><br/>Sag mir &amp; dir</div><div class="LyricsFooter">x</div>'
  assert.equal(parseGeniusLyrics(html), 'Was ist los, du Sibbi?\nJayo wie Kokosnusscreme\nSag mir & dir')
  assert.equal(parseGeniusLyrics('<div>no lyrics here</div>'), null)
  const hits = [
    { full_title: 'WAS LOS (English Translation) by Genius English Translations', title: 'WAS LOS (English Translation)', url: 'https://genius.com/t', primary_artist: { name: 'Genius English Translations' } },
    { full_title: 'WAS LOS by Veysel & AVIE', title: 'WAS LOS', url: 'https://genius.com/a', primary_artist: { name: 'Veysel & AVIE' } },
  ]
  assert.equal(pickHit(hits, { title: 'WAS LOS', artist: 'Veysel, AVIE' }), 'https://genius.com/a')
  assert.equal(pickHit(hits, { title: 'Gassan', artist: '3robi' }), null)
}
{
  // ZS Sound: AutoEQ index (best source per model) and ParametricEQ parsing with range checks.
  const { parseIndex, parseParametric } = await import('../electron/autoeq.ts')
  const idx = parseIndex([
    '- [Sony WH-1000XM4](./Rtings/HMS%20II.3%20over-ear/Sony%20WH-1000XM4) by Rtings on HMS II.3',
    '- [Sony WH-1000XM4](./oratory1990/over-ear/Sony%20WH-1000XM4) by oratory1990',
    '- [Odd One](./someone/in-ear/Odd%20One) by someone',
    'not a line',
  ].join('\n'))
  assert.deepEqual(idx.map((e) => [e.name, e.source]), [['Sony WH-1000XM4', 'oratory1990'], ['Odd One', 'someone']])
  const p = parseParametric('Preamp: -6.1 dB\nFilter 1: ON LSC Fc 105 Hz Gain -4.2 dB Q 0.70\nFilter 2: ON PK Fc 143 Hz Gain -5.2 dB Q 1.10\nFilter 3: ON PK Fc 99999 Hz Gain 3 dB Q 1\nFilter 4: OFF PK Fc 1000 Hz Gain 3 dB Q 1')
  assert.equal(p.preamp, -6.1)
  assert.deepEqual(p.filters, [{ type: 'LSC', fc: 105, gain: -4.2, q: 0.7 }, { type: 'PK', fc: 143, gain: -5.2, q: 1.1 }])
}
{
  // Phone remote: nothing without the key, state + commands with it, no referrer leak of the key.
  const remote = await import('../electron/remote.ts')
  if (remote.lanAddress()) {
    const key = 'a'.repeat(64)
    const sent: string[] = []
    const url = await remote.start(key, () => ({ title: 'T', artist: 'A', playing: true }), (c) => sent.push(c))
    assert.ok(url)
    const base = url!.split('/?')[0]
    assert.equal((await fetch(`${base}/state`)).status, 403)
    assert.equal((await fetch(`${base}/state?k=${'b'.repeat(64)}`)).status, 403)
    const page = await fetch(url!)
    assert.equal(page.status, 200)
    assert.equal(page.headers.get('referrer-policy'), 'no-referrer')
    assert.equal(((await (await fetch(`${base}/state?k=${key}`)).json()) as any).title, 'T')
    assert.equal((await fetch(`${base}/cmd?k=${key}&c=next`, { method: 'POST' })).status, 204)
    assert.equal((await fetch(`${base}/cmd?k=${key}&c=rm`, { method: 'POST' })).status, 404)
    assert.deepEqual(sent, ['next'])
    remote.stop()
  }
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

// Undo: what was removed goes back to its place, even if the list changed since; Christmas turns on by itself in season.
const { takeOut, putBack, inSeason } = await import('../src/audio/algo.ts')
const cut = takeOut(['a', 'b', 'c', 'd', 'e'], (_x, i) => i === 1 || i === 3)
assert.deepEqual(cut.kept, ['a', 'c', 'e'])
assert.deepEqual(putBack(cut.kept, cut.removed), ['a', 'b', 'c', 'd', 'e'])
assert.deepEqual(putBack([], cut.removed), ['b', 'd'])
assert.deepEqual(putBack(['x', 'y', 'z'], [[0, 'a'], [1, 'b']], 2), ['x', 'y', 'a', 'b', 'z'])
assert.deepEqual([[2026, 10, 30], [2026, 11, 1], [2027, 0, 1], [2027, 0, 2]].map(([y, m, d]) => inSeason(new Date(y, m, d))), [false, true, true, false])

// A music video gives way to its song, never to another version, another artist or a song of a very different length.
const clip = t('v', 'Djaksparo Feat. Gambi - Scuba (Clip officiel)', 'Djaksparo', 178)
assert.equal(pickSong(clip, [t('a', 'Scuba', 'Djaksparo, Gambi', 166), t('b', 'Scuba', 'Djaksparo', 120)])?.id, 'a')
assert.equal(pickSong(clip, [t('a', 'Scuba (Remix)', 'Djaksparo', 170), t('b', 'Scuba', 'Autre', 170), t('c', 'Scuba 2', 'Djaksparo', 170), t('d', 'Scuba', 'Djaksparo', 60)]), null)
assert.equal(pickSong(t('v', 'Solo (Live)', 'X', 200), [t('a', 'Solo', 'X', 200)]), null)
assert.equal(pickSong(t('v', 'Solo [Official Music Video]', 'XVEVO', 200), [t('a', 'Solo (Album Version)', 'X', 195), { ...t('w', 'Solo', 'X', 200), video: true }])?.id, 'a')

// And back: the video of a song, the real one before a picture of the cover, never another song's.
const song = t('s', 'Dedans', 'L2B', 174)
assert.equal(pickClip(song, [t('x', 'Daytona', 'L2B', 191), t('y', 'Dedans (Audio officiel)', 'L2B', 174), t('z', 'Dedans (Clip officiel)', 'L2B', 238)])?.id, 'z')
assert.equal(pickClip(song, [t('x', 'Dedans (Live)', 'L2B', 180), t('y', 'Dedans', 'Autre', 174)]), null)

// Official songs first, unless another take is asked for; the same song is listed once.
const { official, once, isTake, songKey, credit } = await import('../src/audio/official.ts')
const idsOf = (list: { id: string }[]) => list.map((x) => x.id).join('')
const hits = [t('a', 'Djadja (Remix)', 'Aya Nakamura'), t('b', 'Djadja', 'Aya Nakamura'), t('c', 'Djadja (Live à Bercy)', 'Aya Nakamura'), t('d', 'Djadja (Official Audio)', 'Aya Nakamura, X', 183), t('e', 'Djadja', 'Autre')]
assert.equal(idsOf(official('djadja', hits)), 'beac')
assert.equal(idsOf(official('djadja remix', hits)), 'abce')
for (const [title, take] of [['Live Your Life', false], ['Alive', false], ['Song - Live at Wembley', true], ['Song [Slowed + Reverb]', true], ['Undercover', false], ['Song (Clip officiel)', true]] as const) assert.equal(isTake(title), take, title)
assert.equal(idsOf(once([t('a', 'Intro', 'X', 60), t('b', 'Intro', 'X', 95), t('c', 'Intro', 'X', 61), t('a', 'Intro', 'X', 60)])), 'ab', 'two different intros stay')
assert.equal(idsOf(once([t('a', 'Bébé', 'Nino'), t('b', 'Autre', 'Nino')], [t('z', 'Bebe (feat. X)', 'NINO')])), 'b')
assert.equal(once([t('a', 'Solo', 'X'), { ...t('Lfile', 'Solo', 'X'), thumbnail: 'zsa://cover/Lfile' }]).length, 2, 'a file on this PC is not the stream')
assert.notEqual(songKey(t('', '÷', 'Ed')), songKey(t('', '×', 'Ed')))
// Everyone on the song is in its artist line, not in the title.
const named = (title: string, artist: string) => { const c = credit(t('', title, artist)); return `${c.title} / ${c.artist}` }
assert.equal(named('Qui sait ? (avec ElGrandeToto)', 'Niro'), 'Qui sait ? / Niro, ElGrandeToto')
assert.equal(named('Solo (feat. A, B & C) [Remix]', 'X'), 'Solo [Remix] / X, A, B, C')
assert.equal(named('Solo ft. Gambi', 'X, Gambi'), 'Solo / X, Gambi')
assert.equal(named('Djaksparo Feat. Gambi - Scuba (Clip officiel)', 'Djaksparo'), 'Djaksparo Feat. Gambi - Scuba (Clip officiel) / Djaksparo')
assert.equal(named('Nuit (avec La Fouine & The Weeknd)', 'X'), 'Nuit / X, La Fouine, The Weeknd')
for (const title of ['Stay (With Me)', 'Smile (With a Friend)', 'Danser (avec toi)', 'Dance With Somebody', 'Left Side']) assert.equal(named(title, 'X'), `${title} / X`)
assert.deepEqual(credit({ ...t('', 'A (avec B)', 'X'), artistId: 'UCx' }).artistIds, ['UCx', ''])
// Importing a playlist: a live nobody asked for loses to the song.
assert.ok(score(item, t('x', 'Housewife', 'Tate McRae', 212)) > score(item, t('y', 'Housewife (Live)', 'Tate McRae', 209)))

// Small updates: 0.1.7 < 0.1.71 < 0.1.72 < 0.1.8 < 0.2.0.
const order = ['0.1.7', '0.1.71', '0.1.72', '0.1.8', '0.1.9', '0.2.0', '1.0.0']
for (const [i, a] of order.entries()) for (const [j, b] of order.entries()) assert.equal(isNewer(a, b), i > j, `${a} vs ${b}`)

console.log('ZS algo OK')
