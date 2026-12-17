// ZS Lyrics: real lyrics first (LRCLIB synced, YouTube Music, LRCLIB plain, Genius), then ZS AI on disk:
// real text synced word by word ('aligned'), or lyrics ZS AI wrote itself ('written') when nobody has them.
// Also translates lyrics line by line (shown under the original, like YouTube Music).
import fs from 'fs'
import path from 'path'
import { net } from 'electron'
import { syncedLyrics, plainLyrics, type LyricLine } from './lrclib'
import { geniusLyrics } from './genius'
import * as ytm from './ytmusic'

export type LyricsSource = 'lrclib' | 'youtube' | 'genius' | 'zsai'
export type AiMode = 'aligned' | 'written'
export interface LyricsResult { synced: LyricLine[] | null; plain: string | null; source: LyricsSource | null; lang?: string | null; ai?: AiMode }
interface AiFile { lang: string | null; mode: AiMode; lines: LyricLine[] }

let dir = ''
export function initLyrics(userData: string) {
  dir = path.join(userData, 'zs-lyrics')
}

const aiFile = (id: string) => path.join(dir, `${id}.json`)

function readAi(id: string): AiFile | null {
  try {
    const j = JSON.parse(fs.readFileSync(aiFile(id), 'utf8'))
    // Before 0.0.7 the file was just the lines.
    const f: AiFile = Array.isArray(j) ? { lang: null, mode: 'written', lines: j } : j
    return Array.isArray(f.lines) && f.lines.length ? f : null
  } catch {
    return null
  }
}

/** Saves ZS AI lines (validated: they come from the renderer). */
export function saveAi(id: string, lines: unknown, meta: unknown): boolean {
  if (!dir || !Array.isArray(lines) || !lines.length || lines.length > 2000) return false
  const m = (meta ?? {}) as { lang?: unknown; mode?: unknown }
  const mode: AiMode = m.mode === 'aligned' ? 'aligned' : 'written'
  const lang = typeof m.lang === 'string' && /^[a-z]{2,3}$/.test(m.lang) ? m.lang : null
  const clean = lines
    .filter((l): l is LyricLine => typeof l?.time === 'number' && Number.isFinite(l.time) && typeof l?.text === 'string')
    .map((l) => {
      const words = Array.isArray(l.words)
        ? l.words
          .filter((w) => typeof w?.t === 'number' && Number.isFinite(w.t) && typeof w?.w === 'string')
          .slice(0, 80)
          .map((w) => ({ t: Math.max(0, w.t), w: w.w.slice(0, 60) }))
        : undefined
      return { time: Math.max(0, l.time), text: l.text.slice(0, 300), ...(words?.length ? { words } : {}) }
    })
  if (!clean.length) return false
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(aiFile(id), JSON.stringify({ lang, mode, lines: clean } satisfies AiFile))
  return true
}

const langCache = new Map<string, Promise<string | null>>()
/** Language of plain lyrics (detected by the translation endpoint): ZS AI then listens in that language. */
function detectLang(id: string, text: string): Promise<string | null> {
  let hit = langCache.get(id)
  if (!hit) {
    hit = translateChunk(text.slice(0, 400), 'en').then((r) => r.from.split('-')[0].toLowerCase() || null).catch(() => null)
    langCache.set(id, hit)
    if (langCache.size > 300) langCache.delete(langCache.keys().next().value!)
  }
  return hit
}

// Provider credit ("Source : LyricFind") that lyrics cached before 0.0.9 kept as their last line.
const CREDIT = /^\s*sources?\s*:/i
const noCredit = (lines: LyricLine[]) => lines.filter((l) => !CREDIT.test(l.text))

export async function getLyrics(id: string, t: { title: string; artist: string; duration: number }): Promise<LyricsResult> {
  const [synced, yt] = await Promise.all([syncedLyrics(id, t), ytm.lyrics(id).catch(() => null)])
  if (synced) return { synced, plain: null, source: 'lrclib' }
  const ai = readAi(id)
  if (ai?.mode === 'aligned') return { synced: noCredit(ai.lines), plain: null, source: 'zsai', lang: ai.lang, ai: 'aligned' }
  const plain: [string | null, LyricsSource] | null = yt
    ? [yt, 'youtube']
    : await plainLyrics(id, t).then((p) => (p ? [p, 'lrclib' as const] : null))
  const found = plain ?? (await geniusLyrics(t, httpFetch).then((g) => (g ? [g, 'genius' as const] as [string, LyricsSource] : null)).catch(() => null))
  if (found?.[0]) return { synced: null, plain: found[0], source: found[1], lang: await detectLang(id, found[0]) }
  if (ai) return { synced: noCredit(ai.lines), plain: null, source: 'zsai', lang: ai.lang, ai: 'written' }
  return { synced: null, plain: null, source: null }
}

// --- translation (Google Translate's public endpoint, no key) ---
const tcache = new Map<string, Promise<string[] | null>>()
const LANG = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/

// Chromium's network stack in the app; plain fetch when run outside Electron (tests).
const httpFetch: typeof fetch = typeof net?.fetch === 'function' ? (net.fetch.bind(net) as typeof fetch) : fetch
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }

async function json(url: string, init?: RequestInit): Promise<any> {
  const res = await httpFetch(url, { ...init, signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`translate HTTP ${res.status}`)
  return res.json()
}

// Several free endpoints, tried in order: Google rate-limits some of them per client (HTTP 429), not all at once.
const ENDPOINTS: ((text: string, to: string) => Promise<{ text: string; from: string }>)[] = [
  async (text, to) => {
    const j = await json(`https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${to}`, { method: 'POST', headers: FORM, body: new URLSearchParams({ q: text }) })
    const first = j?.[0]
    return Array.isArray(first) ? { text: String(first[0] ?? ''), from: String(first[1] ?? '') } : { text: String(first ?? ''), from: '' }
  },
  async (text, to) => {
    const j = await json(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${to}&dt=t`, { method: 'POST', headers: FORM, body: new URLSearchParams({ q: text }) })
    return { text: (j?.[0] ?? []).map((s: any) => s?.[0] ?? '').join(''), from: String(j?.[2] ?? '') }
  },
  async (text, to) => {
    const j = await json(`https://api.mymemory.translated.net/get?${new URLSearchParams({ q: text.slice(0, 480), langpair: `Autodetect|${to}` })}`)
    return { text: String(j?.responseData?.translatedText ?? ''), from: String(j?.responseData?.detectedLanguage ?? '') }
  },
]

async function translateChunk(text: string, to: string): Promise<{ text: string; from: string }> {
  let last: unknown
  for (const endpoint of ENDPOINTS) {
    try {
      const r = await endpoint(text, to)
      if (r.text.trim()) return r
    } catch (e) {
      last = e
    }
  }
  throw last ?? new Error('translate: no result')
}

/** Translations aligned with `lines` ('' for empty lines), or null when the lyrics are already in that language. */
export function translate(lines: unknown, to: unknown): Promise<string[] | null> {
  if (!Array.isArray(lines) || typeof to !== 'string' || !LANG.test(to)) return Promise.resolve(null)
  const src = lines.slice(0, 2000).map((l) => (typeof l === 'string' ? l.replace(/\n/g, ' ').slice(0, 300) : ''))
  const key = `${to}\u0000${src.join('\n')}`
  let hit = tcache.get(key)
  if (hit) return hit
  hit = (async () => {
    const idx = src.map((l, i) => (l.trim() && l.trim() !== '♪' ? i : -1)).filter((i) => i >= 0)
    if (!idx.length) return null
    const out = src.map(() => '')
    // Batches under ~3500 characters, one line per row.
    let batch: number[] = []
    let size = 0
    const flush = async () => {
      if (!batch.length) return
      const { text, from } = await translateChunk(batch.map((i) => src[i]).join('\n'), to)
      if (from && from.split('-')[0] === to.split('-')[0]) throw new Error('same language')
      const rows = text.split('\n')
      batch.forEach((i, k) => { out[i] = (rows[k] ?? '').trim() })
      batch = []
      size = 0
    }
    try {
      for (const i of idx) {
        if (size + src[i].length > 3500) await flush()
        batch.push(i)
        size += src[i].length + 1
      }
      await flush()
      return out
    } catch (e) {
      // Already in that language: remember it. Network error: try again next time.
      if ((e as Error).message !== 'same language') tcache.delete(key)
      return null
    }
  })()
  tcache.set(key, hit)
  if (tcache.size > 150) tcache.delete(tcache.keys().next().value!)
  return hit
}
