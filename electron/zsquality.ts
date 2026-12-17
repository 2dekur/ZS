import type { AudioFormat, Resolved } from './zsengine'

export type Quality = 'low' | 'normal' | 'high' | 'zs'

/** Auto: the tier a song gets from the measured download speed (kbit/s), with room for the next song preloading at
 *  the same time. Unknown speed (first song): the best, which also measures the link. */
export function autoTier(kbps: number | null): Quality {
  if (kbps === null || kbps >= 800) return 'zs'
  if (kbps >= 300) return 'normal'
  return 'low'
}

export interface StreamMeta {
  quality: Quality // effective tier actually played
  codec: string
  kbps: number
  sampleRate: number
  loudnessDb: number | null
  engine: 'zs' | 'fallback'
  itag: number
}

// Preferred YouTube itags per tier, then nearest bitrate if none exist.
const PREFS: Record<Exclude<Quality, 'zs'>, { itags: number[]; targetKbps: number }> = {
  low: { itags: [249, 139], targetKbps: 50 },
  normal: { itags: [250, 249, 140], targetKbps: 70 },
  high: { itags: [140, 251], targetKbps: 128 },
}

const isOpus = (f: AudioFormat) => /opus/i.test(f.codec) || /webm/i.test(f.mime)

export function pick(r: Resolved, q: Quality): AudioFormat | null {
  if (!r.formats.length) return null
  if (q === 'zs') {
    const itag774 = r.formats.find((f) => f.itag === 774)
    if (itag774) return itag774
    const itag141 = r.formats.find((f) => f.itag === 141)
    if (itag141) return itag141
    const opus = r.formats.filter(isOpus)
    if (opus.length) return opus.reduce((a, b) => (b.kbps > a.kbps ? b : a))
    return r.formats.reduce((a, b) => (b.kbps !== a.kbps ? (b.kbps > a.kbps ? b : a) : b.sampleRate > a.sampleRate ? b : a))
  }
  const tier = PREFS[q]
  for (const itag of tier.itags) {
    const f = r.formats.find((x) => x.itag === itag)
    if (f) return f
  }
  return r.formats.reduce((a, b) => (Math.abs(b.kbps - tier.targetKbps) < Math.abs(a.kbps - tier.targetKbps) ? b : a))
}

export function describe(r: Resolved, f: AudioFormat, requested: Quality): StreamMeta {
  return {
    quality: requested,
    codec: f.codec,
    kbps: f.kbps,
    sampleRate: f.sampleRate,
    loudnessDb: r.loudnessDb,
    engine: r.engine,
    itag: f.itag,
  }
}

// YouTube reports how many dB a track sits above its loudness reference; only ever attenuate so nothing clips.
export function loudnessGain(db: number | null | undefined): number {
  return db != null && db > 0 ? Math.pow(10, -db / 20) : 1
}
