// Smart transitions: where a song's sound really starts and ends (silent intros and outros), measured once on its
// audio. Decoded at 8 kHz so it stays light (~10 MB for a 3 min song, freed right after). Replaces a live level
// meter that misread loud passages as silence and cut songs short.

export interface Edges { head: number; tail: number; duration: number }

const SILENT_DB = -50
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
  // Only real silences: up to 5 s at the start, and outros of 1.5 s or more (a short fade-out stays).
  const head = first * WIN <= 5 ? Math.max(0, first * WIN - 0.1) : 0
  const end = Math.min(duration, (last + 1) * WIN + 0.3)
  return { head, tail: duration - end >= 1.5 ? end : duration, duration }
}

const done = new Map<string, Edges | null>()
const pending = new Set<string>()

/** Starts measuring a song (playing or next: served from ZS Buffer in RAM, no extra download). */
export function analyze(id: string, quality: string) {
  if (done.has(id) || pending.has(id)) return
  pending.add(id)
  fetch(`zsa://stream/${id}?q=${quality}`)
    .then(async (res) => {
      if (!res.ok) return null
      const audio = await new OfflineAudioContext(1, 8000, 8000).decodeAudioData(await res.arrayBuffer())
      return edgesFromSamples(audio.getChannelData(0), audio.sampleRate)
    })
    .catch(() => null)
    .then((e) => {
      done.set(id, e)
      if (done.size > 30) done.delete(done.keys().next().value!)
    })
    .finally(() => pending.delete(id))
}

/** The measured edges, or undefined while they're not ready. */
export const edgesOf = (id: string) => done.get(id) ?? undefined
