// ZS AI lyrics: decodes the song to 16 kHz mono, runs Whisper in a worker (timing of every word), then either
// syncs real lyrics (Genius, YouTube Music, LRCLIB text) on those words, or writes the lyrics itself when none exist.
import type { LyricLine } from '../types'

export interface Chunk { timestamp: [number, number | null]; text: string }
export type AiStage = 'model' | 'listen' | 'write'

// Whisper's usual hallucinations on music (credits from its subtitle training data, loops, music notes).
const JUNK = /sous-titr|amara\.org|merci d'avoir regard|abonnez-vous|thanks for watching|subtitles? by|untertitel|copyright|\b(zdf|wdr|swr|ard|funk)\b|www\.|https?:|\b[\w-]+\.(de|com|fr|net|org|tv|io)\b|^[\s♪♫.…-]*$/i

const norm = (w: string) => w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]/gu, '')

/** Cuts runs of the same word or phrase (up to 6 words) to 2: Whisper loops on beats ("vam-o, vam-o, vam-o…"). */
function collapseRuns<T>(items: T[], key: (x: T) => string): T[] {
  const a = [...items]
  const same = (x: number, y: number, n: number) => {
    for (let k = 0; k < n; k++) if (key(a[x + k]) !== key(a[y + k])) return false
    return true
  }
  for (let n = 1; n <= 6; n++) {
    for (let i = 0; i + n <= a.length; i++) {
      let reps = 1
      while (i + (reps + 1) * n <= a.length && same(i, i + reps * n, n)) reps++
      if (reps > 2) a.splice(i + 2 * n, (reps - 2) * n)
    }
  }
  return a
}

export function collapseRepeats(text: string): string {
  return collapseRuns(text.split(/\s+/).filter(Boolean), norm).join(' ').replace(/[,\s]+$/, '')
}

interface Word { w: string; t: number; e: number }

/** Whisper chunks (a segment or a single word, each with start/end) -> timed words. A segment's words share its time
 *  span by length: Whisper's own word timing costs ~5x the time, too slow to be worth it. */
function toWords(chunks: Chunk[]): Word[] {
  const words: Word[] = []
  for (const c of chunks) {
    const t = c.timestamp?.[0]
    if (typeof t !== 'number' || !Number.isFinite(t)) continue
    const end = c.timestamp?.[1]
    const e = typeof end === 'number' && Number.isFinite(end) && end > t ? end : t
    // "تتتتتتت…": a character looped by Whisper is cut to two.
    const parts = c.text.replace(/(.)\1{3,}/gu, '$1$1').trim().split(/\s+/).filter(Boolean)
    const total = parts.reduce((n, w) => n + w.length, 0) || 1
    let at = 0
    for (const w of parts) {
      words.push({ w, t: t + ((e - t) * at) / total, e: t + ((e - t) * (at + w.length)) / total })
      at += w.length
    }
  }
  return collapseRuns(words, (x) => norm(x.w))
}

/** Lyrics ZS AI wrote itself: Whisper's words grouped into lines at pauses and sentence ends. */
export function toLyricLines(chunks: Chunk[]): LyricLine[] {
  const out: LyricLine[] = []
  let line: Word[] = []
  const flush = () => {
    const text = line.map((x) => x.w).join(' ').replace(/\s+([,.!?])/g, '$1')
    if (line.length && !JUNK.test(text)) out.push({ time: Math.max(0, line[0].t), text, words: line.map((x) => ({ t: x.t, w: x.w })) })
    line = []
  }
  for (const w of toWords(chunks)) {
    const prev = line[line.length - 1]
    if (prev && (w.t - prev.e > 0.6 || line.length >= 12 || (/[.!?]$/.test(prev.w) && line.length >= 3))) flush()
    line.push(w)
  }
  flush()
  // A chorus line twice is fine, three times in a row is a loop.
  return out.filter((l, i) => !(i >= 2 && norm(l.text) === norm(out[i - 1].text) && norm(l.text) === norm(out[i - 2].text)))
}

const similar = (a: string, b: string) => {
  if (a === b) return 1
  if (a.length < 3 || b.length < 3) return 0
  // One edit apart, or the same first 4 letters ("sibbi" ~ "siebisch"): Whisper's spelling of a real word.
  if (a.slice(0, 4) === b.slice(0, 4)) return 0.7
  if (Math.abs(a.length - b.length) > 1) return 0
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) ? 0.7 : 0
}

/** Real lyrics + Whisper's timed words -> synced lines (null when too few words match to trust the timing). */
export function alignLyrics(text: string, chunks: Chunk[]): LyricLine[] | null {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  const real = lines.flatMap((l, li) => l.split(/\s+/).map((w) => ({ li, w, n: norm(w) }))).filter((x) => x.n)
  const heard = toWords(chunks).map((x) => ({ n: norm(x.w), t: x.t })).filter((x) => x.n)
  if (!real.length || !heard.length) return null
  // Needleman-Wunsch: best monotonic matching of the real words onto the heard ones.
  const R = real.length
  const H = heard.length
  const score = new Float32Array((R + 1) * (H + 1))
  const from = new Uint8Array((R + 1) * (H + 1)) // 1 = match, 2 = skip real, 3 = skip heard
  for (let i = 1; i <= R; i++) {
    for (let j = 1; j <= H; j++) {
      const k = i * (H + 1) + j
      const m = score[k - H - 2] + similar(real[i - 1].n, heard[j - 1].n)
      const up = score[k - H - 1]
      const left = score[k - 1]
      if (m >= up && m >= left && similar(real[i - 1].n, heard[j - 1].n) > 0) { score[k] = m; from[k] = 1 }
      else if (up >= left) { score[k] = up; from[k] = 2 }
      else { score[k] = left; from[k] = 3 }
    }
  }
  const times: (number | null)[] = real.map(() => null)
  let matched = 0
  for (let i = R, j = H; i > 0 && j > 0;) {
    const f = from[i * (H + 1) + j]
    if (f === 1) { times[i - 1] = heard[j - 1].t; matched++; i--; j-- }
    else if (f === 2 || f === 0) i--
    else j--
  }
  if (matched < Math.max(4, real.length * 0.25)) return null
  // Words Whisper didn't catch: placed between their matched neighbours.
  const known = times.map((t, i) => (t === null ? -1 : i)).filter((i) => i >= 0)
  for (let i = 0; i < R; i++) {
    if (times[i] !== null) continue
    const before = known.filter((k) => k < i).pop()
    const after = known.find((k) => k > i)
    if (before === undefined) times[i] = times[after!]
    else if (after === undefined) times[i] = times[before]! + (i - before) * 0.3
    else times[i] = times[before]! + ((times[after]! - times[before]!) * (i - before)) / (after - before)
  }
  return lines.map((text, li) => {
    const ws = real.map((r, i) => ({ r, t: times[i]! })).filter((x) => x.r.li === li)
    return { time: ws[0]?.t ?? 0, text, words: ws.map((x) => ({ t: x.t, w: x.r.w })) }
  }).filter((l) => l.words.length)
}

async function decode16k(id: string): Promise<Float32Array> {
  const res = await fetch(`zsa://stream/${id}?q=low`)
  if (!res.ok) throw new Error(`audio HTTP ${res.status}`)
  const audio = await new OfflineAudioContext(1, 16000, 16000).decodeAudioData(await res.arrayBuffer())
  // Voice focus (measured: Whisper 20% faster, cleaner lines): cut the 808/kick under 150 Hz and the hats over 6 kHz.
  // The mono context also mixes the stereo down.
  const ctx = new OfflineAudioContext(1, audio.length, 16000)
  const src = ctx.createBufferSource()
  src.buffer = audio
  const hp = ctx.createBiquadFilter()
  hp.type = 'highpass'
  hp.frequency.value = 150
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 6000
  src.connect(hp).connect(lp).connect(ctx.destination)
  src.start()
  return (await ctx.startRendering()).getChannelData(0)
}

let worker: Worker | null = null
let jobs = 0
type Done = { chunks: Chunk[]; language: string | null }
const waiting = new Map<number, { onProgress: (s: AiStage, pct?: number) => void; resolve: (d: Done) => void; reject: (e: Error) => void }>()

// The model holds GPU memory and RAM: the worker is closed 15 s after its last job, everything is given back.
let idleTimer: ReturnType<typeof setTimeout> | undefined
function releaseWhenIdle() {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    if (waiting.size) return
    worker?.terminate()
    worker = null
  }, 15_000)
}

/** ZS AI turned off: stops what is running now and gives all its memory back at once. */
export function stopAi() {
  clearTimeout(idleTimer)
  worker?.terminate()
  worker = null
  for (const w of waiting.values()) w.reject(new Error('ZS AI off'))
  waiting.clear()
}

function getWorker() {
  clearTimeout(idleTimer)
  if (worker) return worker
  worker = new Worker(new URL('./zsai.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e) => {
    const { job, type, stage, pct, chunks, language, message } = e.data
    const w = waiting.get(job)
    if (!w) return
    if (type === 'progress') w.onProgress(stage, pct)
    else {
      waiting.delete(job)
      if (!waiting.size) releaseWhenIdle()
      if (type === 'done') w.resolve({ chunks, language })
      else w.reject(new Error(message))
    }
  }
  return worker
}

/**
 * ZS AI for one song. With `text` (real lyrics): syncs them word by word ('aligned'). Without: writes them ('written').
 * `language` forces Whisper's language (from the real lyrics, or picked by the user). Saved so it runs once per song.
 */
export async function transcribe(
  id: string,
  onProgress: (s: AiStage, pct?: number) => void,
  opts: { language?: string; text?: string } = {},
): Promise<{ lines: LyricLine[]; lang: string | null; mode: 'aligned' | 'written' }> {
  onProgress('listen')
  const pcm = await decode16k(id)
  const job = ++jobs
  const { chunks, language } = await new Promise<Done>((resolve, reject) => {
    waiting.set(job, { onProgress, resolve, reject })
    getWorker().postMessage({ job, pcm, language: opts.language }, [pcm.buffer])
  })
  const aligned = opts.text ? alignLyrics(opts.text, chunks) : null
  const result = aligned
    ? { lines: aligned, lang: language, mode: 'aligned' as const }
    : { lines: opts.text ? [] : toLyricLines(chunks), lang: language, mode: 'written' as const }
  if (result.lines.length) await window.zsound.saveAiLyrics(id, result.lines, { lang: result.lang, mode: result.mode })
  return result
}
