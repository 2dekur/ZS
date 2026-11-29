// ZS AI lyrics: decodes the song to 16 kHz mono, runs Whisper in a worker, turns its segments into synced lines.
import type { LyricLine } from '../types'

export interface Chunk { timestamp: [number, number | null]; text: string }
export type AiStage = 'model' | 'listen' | 'write'

// Whisper's usual hallucinations on music (credits from its subtitle training data, loops, music notes).
const JUNK = /sous-titr|amara\.org|merci d'avoir regard|abonnez-vous|thanks for watching|subtitles? by|untertitel|copyright|\b(zdf|wdr|swr|ard|funk)\b|www\.|https?:|\b[\w-]+\.(de|com|fr|net|org|tv|io)\b|^[\s♪♫.…-]*$/i

/** Whisper segments -> synced lyric lines: cleaned, no hallucinated credits, no endless repeats. */
export function toLyricLines(chunks: Chunk[]): LyricLine[] {
  const out: LyricLine[] = []
  let repeat = 0
  for (const c of chunks) {
    const text = c.text.replace(/\s+/g, ' ').trim()
    const time = c.timestamp?.[0]
    if (!text || JUNK.test(text) || typeof time !== 'number' || !Number.isFinite(time)) continue
    const prev = out[out.length - 1]
    repeat = prev && prev.text.toLowerCase() === text.toLowerCase() ? repeat + 1 : 0
    if (repeat >= 2) continue // a chorus line twice is fine, a loop is not
    out.push({ time: Math.max(0, time), text })
  }
  return out.sort((a, b) => a.time - b.time)
}

async function decode16k(id: string): Promise<Float32Array> {
  const res = await fetch(`zsa://stream/${id}?q=low`)
  if (!res.ok) throw new Error(`audio HTTP ${res.status}`)
  const audio = await new OfflineAudioContext(1, 16000, 16000).decodeAudioData(await res.arrayBuffer())
  if (audio.numberOfChannels === 1) return audio.getChannelData(0)
  const a = audio.getChannelData(0)
  const b = audio.getChannelData(1)
  const mono = new Float32Array(a.length)
  for (let i = 0; i < a.length; i++) mono[i] = (a[i] + b[i]) / 2
  return mono
}

let worker: Worker | null = null
let jobs = 0
const waiting = new Map<number, { onProgress: (s: AiStage, pct?: number) => void; resolve: (l: LyricLine[]) => void; reject: (e: Error) => void }>()

function getWorker() {
  if (worker) return worker
  worker = new Worker(new URL('./zsai.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e) => {
    const { job, type, stage, pct, chunks, message } = e.data
    const w = waiting.get(job)
    if (!w) return
    if (type === 'progress') w.onProgress(stage, pct)
    else {
      waiting.delete(job)
      if (type === 'done') w.resolve(toLyricLines(chunks))
      else w.reject(new Error(message))
    }
  }
  return worker
}

/** Writes synced lyrics for a song with ZS AI, saves them (so it runs once per song) and returns them. */
export async function transcribe(id: string, onProgress: (s: AiStage, pct?: number) => void): Promise<LyricLine[]> {
  onProgress('listen')
  const pcm = await decode16k(id)
  const job = ++jobs
  const lines = await new Promise<LyricLine[]>((resolve, reject) => {
    waiting.set(job, { onProgress, resolve, reject })
    getWorker().postMessage({ job, pcm }, [pcm.buffer])
  })
  if (lines.length) await window.zsound.saveAiLyrics(id, lines)
  return lines
}
