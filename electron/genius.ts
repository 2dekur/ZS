// Genius: lyrics written by people, for songs LRCLIB and YouTube Music don't have. Plain text (ZS AI syncs it).
// No Electron import: the caller passes its fetch (Chromium's network stack in the app), so this stays testable.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'

const decode = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')

/** End index (after "</div>") of the div opening at `start`, counting nested divs. */
function divEnd(html: string, start: number): number {
  const re = /<div\b|<\/div>/g
  re.lastIndex = start
  let depth = 0
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[0] === '</div>' ? -1 : 1
    if (depth === 0) return m.index + 6
  }
  return html.length
}

/** Lyrics text from a Genius song page: the lyric containers, minus their headers, [Section] tags removed. */
export function parseGeniusLyrics(html: string): string | null {
  const parts: string[] = []
  for (const m of html.matchAll(/<div[^>]*data-lyrics-container="true"[^>]*>/g)) {
    let block = html.slice(m.index!, divEnd(html, m.index!))
    // Headers inside the container (contributors, translations menu) are marked to be left out.
    for (let i = block.search(/<div[^>]*data-exclude-from-selection="true"/); i > 0; i = block.search(/<div[^>]*data-exclude-from-selection="true"/)) {
      block = block.slice(0, i) + block.slice(divEnd(block, i))
    }
    parts.push(decode(block.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')))
  }
  const text = parts.join('\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => !/^\[.*\]$/.test(l))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text || null
}

const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/[^a-z0-9]+/).filter(Boolean)

/** Best song hit: same title and an overlapping artist (Genius also lists translations and playlists). */
export function pickHit(hits: { full_title?: string; title?: string; url?: string; primary_artist?: { name?: string } }[], t: { title: string; artist: string }): string | null {
  const title = words(t.title).join(' ')
  const artists = new Set(words(t.artist))
  for (const h of hits) {
    if (!h.url || /translation/i.test(h.full_title ?? '')) continue
    const sameTitle = words(h.title ?? '').join(' ') === title
    const sameArtist = words(h.primary_artist?.name ?? '').some((w) => artists.has(w))
    if (sameTitle && sameArtist) return h.url
  }
  return null
}

export async function geniusLyrics(t: { title: string; artist: string }, http: typeof fetch): Promise<string | null> {
  const title = t.title.replace(/\s*[([].*?[)\]]\s*/g, ' ').trim()
  const q = `${t.artist.split(',')[0].trim()} ${title}`
  const res = await http(`https://genius.com/api/search/multi?per_page=5&q=${encodeURIComponent(q)}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(7000) })
  if (!res.ok) return null
  const j = (await res.json()) as any
  const hits = (j?.response?.sections ?? []).find((s: any) => s.type === 'song')?.hits?.map((h: any) => h.result) ?? []
  const url = pickHit(hits, { title, artist: t.artist })
  if (!url || !/^https:\/\/genius\.com\//.test(url)) return null
  const page = await http(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) })
  return page.ok ? parseGeniusLyrics(await page.text()) : null
}
