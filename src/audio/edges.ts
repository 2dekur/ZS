// Smart transitions: where a song's sound really starts and ends (silent intros and outros), measured once on its
// audio (decoded once, freed right after). Replaces a live level
// meter that misread loud passages as silence and cut songs short.

import { measure } from './r128'

export interface Edges { head: number; tail: number; duration: number }

const SILENT_DB = -55
const WIN = 0.25 // seconds per loudness window

/** Pure: first and last loud window of mono samples. tail = duration when the song plays to its end. */
export function edgesFromSamples(samples: Float32Array, rate: number): Edges {
  const n = Math.max(1, Math.round(rate * WIN))
  const windows = Math.floor(samples.length / n)
  const duration = samples.length / rate
  const loud = (w: number) => {
    let sum = 0
    for (let i = w * n; i < (w + 1) * n; i++) sum += samples[i] * samples[i]
    return 10 * Math.log10(sum / n + 1e-12) > SILENT_DB
  }
  let first = 0
  while (first < windows && !loud(first)) first++
  if (first >= windows) return { head: 0, tail: duration, duration } // silent or unreadable: change nothing
  let last = windows - 1
  while (last > first && !loud(last)) last--
  // Only real silences: up to 5 s at the start, and outros of 1.2 s or more (a short fade-out stays).
  const head = first * WIN <= 5 ? Math.max(0, first * WIN - 0.1) : 0
  const end = Math.min(duration, (last + 1) * WIN + 0.3)
  return { head, tail: duration - end >= 1.2 ? end : duration, duration }
}

/** Pure: the second a song is really over. Its last sound when that was measured, and never past its official length
 *  (0: unknown): some files end on minutes of blank. */
export function soundEnd(edge: Edges | undefined, file: number, official: number): number {
  const sound = edge && edge.tail < edge.duration ? edge.tail : file
  return Math.min(sound, file, official > 0 ? official + 2 : file)
}

const done = new Map<string, Edges | null>()
const pending = new Map<string, Promise<void>>()

// Loudness per song (EBU R128), kept between sessions: a song is measured once, ever (last 3000 songs).
const LOUD_KEY = 'zs.lufs'
let loud: Record<string, [number, number]> = {}
try { loud = JSON.parse(localStorage.getItem(LOUD_KEY) ?? '{}') } catch { /* fresh */ }
let saveTimer: ReturnType<typeof setTimeout> | undefined
function remember(id: string, m: { lufs: number; peakDb: number }) {
  delete loud[id]
  loud[id] = [Math.round(m.lufs * 10) / 10, Math.round(m.peakDb * 10) / 10]
  const keys = Object.keys(loud)
  for (const k of keys.slice(0, Math.max(0, keys.length - 3000))) delete loud[k]
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { try { localStorage.setItem(LOUD_KEY, JSON.stringify(loud)) } catch { /* full: kept for this session */ } }, 2000)
}

/** Starts measuring a song (playing or next: served from ZS Buffer in RAM, no extra download): where its sound
 *  starts and ends, and how loud it is. Decoded once at 16 kHz stereo (~25 MB for 3 min, freed right after). */
export function analyze(id: string, quality: string): Promise<void> {
  if (done.has(id)) return Promise.resolve()
  const running = pending.get(id)
  if (running) return running
  const job = fetch(`zsa://stream/${id}?q=${quality}`)
    .then(async (res) => {
      if (!res.ok) return null
      const audio = await new OfflineAudioContext(2, 16000, 16000).decodeAudioData(await res.arrayBuffer())
      const channels = Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, c) => audio.getChannelData(c))
      if (!loud[id]) { const m = measure(channels, audio.sampleRate); if (m) remember(id, m) }
      return edgesFromSamples(channels[0], audio.sampleRate)
    })
    .catch(() => null)
    .then((e) => {
      done.set(id, e)
      if (done.size > 30) done.delete(done.keys().next().value!)
    })
    .finally(() => pending.delete(id))
  pending.set(id, job)
  return job
}

/** The measured edges, or undefined while they're not ready. */
export const edgesOf = (id: string) => done.get(id) ?? undefined
/** The measured loudness, or undefined before the song's first analysis. */
export const loudnessOf = (id: string) => (loud[id] ? { lufs: loud[id][0], peakDb: loud[id][1] } : undefined)
