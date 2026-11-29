// Lyrics from LRCLIB (open lyrics database, no key): time-synced when it has them, plain text otherwise.
export interface LyricLine { time: number; text: string; words?: { t: number; w: string }[] }

const UA = { 'User-Agent': 'Zsound (https://github.com/2dekur/ZS)' }
interface Found { synced: LyricLine[] | null; plain: string | null }
const cache = new Map<string, Promise<Found>>()

export function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = []
  for (const row of lrc.split(/\r?\n/)) {
    const stamps = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)]
    const text = row.replace(/\[[^\]]*\]/g, '').trim()
    for (const s of stamps) lines.push({ time: Number(s[1]) * 60 + Number(s[2]), text })
  }
  return lines.sort((a, b) => a.time - b.time)
}

const clean = (s: string) => s.replace(/\s*[([].*?[)\]]\s*/g, ' ').replace(/\s+-\s+.*$/, '').trim()

// One LRCLIB lookup per track (exact match, then search), kept for both synced and plain lyrics.
function lookup(key: string, t: { title: string; artist: string; duration: number }): Promise<Found> {
  let hit = cache.get(key)
  if (hit) return hit
  hit = (async () => {
    const artist = t.artist.split(',')[0].trim()
    const title = clean(t.title)
    let synced: string | null = null
    let plain: string | null = null
    try {
      const q = new URLSearchParams({ artist_name: artist, track_name: title, ...(t.duration ? { duration: String(Math.round(t.duration)) } : {}) })
      const r = await fetch(`https://lrclib.net/api/get?${q}`, { headers: UA, signal: AbortSignal.timeout(6000) })
      if (r.ok) {
        const j = (await r.json()) as any
        synced = j?.syncedLyrics ?? null
        plain = j?.plainLyrics ?? null
      }
      if (!synced) {
        const search = new URLSearchParams({ q: `${artist} ${title}` })
        const found = (await (await fetch(`https://lrclib.net/api/search?${search}`, { headers: UA, signal: AbortSignal.timeout(6000) })).json()) as any[]
        const near = found.filter((f) => !t.duration || Math.abs(f.duration - t.duration) <= 4)
        synced = near.find((f) => f.syncedLyrics)?.syncedLyrics ?? null
        plain ??= near.find((f) => f.plainLyrics)?.plainLyrics ?? null
      }
    } catch { /* offline or LRCLIB down */ }
    const lines = synced ? parseLrc(synced) : null
    return { synced: lines?.length ? lines : null, plain: plain?.trim() || null }
  })()
  cache.set(key, hit)
  return hit
}

export async function syncedLyrics(key: string, t: { title: string; artist: string; duration: number }): Promise<LyricLine[] | null> {
  return (await lookup(key, t)).synced
}

export async function plainLyrics(key: string, t: { title: string; artist: string; duration: number }): Promise<string | null> {
  return (await lookup(key, t)).plain
}
