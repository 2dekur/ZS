// Loudness the way broadcasters measure it (ITU-R BS.1770 / EBU R128): K-weighting, 400 ms blocks every 100 ms,
// absolute gate at -70 LUFS and relative gate 10 LU under. Measured by Zsound on the song itself, so streams and
// files on this PC end up at the same perceived level. Pure, tested in scripts/check-algo.ts.

/** Where every song is brought: -14 LUFS, the level most streaming services use. */
export const TARGET_LUFS = -14
const MAX_BOOST_DB = 6

type Biquad = [number, number, number, number, number] // b0 b1 b2 a1 a2

/** The two K-weighting filters for any sample rate (same design as libebur128). */
function kWeighting(rate: number): [Biquad, Biquad] {
  let f0 = 1681.974450955533
  const G = 3.999843853973347
  let Q = 0.7071752369554196
  let K = Math.tan((Math.PI * f0) / rate)
  const Vh = Math.pow(10, G / 20)
  const Vb = Math.pow(Vh, 0.4996667741545416)
  let a0 = 1 + K / Q + K * K
  const shelf: Biquad = [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0]
  f0 = 38.13547087602444
  Q = 0.5003270373238773
  K = Math.tan((Math.PI * f0) / rate)
  a0 = 1 + K / Q + K * K
  const highpass: Biquad = [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0]
  return [shelf, highpass]
}

function filter(x: Float32Array, [b0, b1, b2, a1, a2]: Biquad): Float32Array {
  const y = new Float32Array(x.length)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v
    y[i] = v
  }
  return y
}

/** Integrated loudness (LUFS) and sample peak (dBFS) of one song. null when it is silent or too short. */
export function measure(channels: Float32Array[], rate: number): { lufs: number; peakDb: number } | null {
  if (!channels.length || !channels[0].length) return null
  const [shelf, hp] = kWeighting(rate)
  let peak = 0
  for (const ch of channels) for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > peak) peak = a }
  const weighted = channels.map((ch) => filter(filter(ch, shelf), hp))
  const block = Math.round(rate * 0.4)
  const hop = Math.round(rate * 0.1)
  const n = weighted[0].length
  if (n < block) return null
  // Running sum of squares per channel, so each 400 ms block costs O(1).
  const cum = weighted.map((w) => {
    const c = new Float64Array(w.length + 1)
    for (let i = 0; i < w.length; i++) c[i + 1] = c[i] + w[i] * w[i]
    return c
  })
  const powers: number[] = []
  for (let s = 0; s + block <= n; s += hop) {
    let z = 0
    for (const c of cum) z += (c[s + block] - c[s]) / block
    powers.push(z)
  }
  const lk = (p: number) => -0.691 + 10 * Math.log10(p)
  const abs = powers.filter((p) => p > 0 && lk(p) > -70)
  if (!abs.length) return null
  const rel = lk(abs.reduce((a, b) => a + b, 0) / abs.length) - 10
  const gated = abs.filter((p) => lk(p) > rel)
  const lufs = lk(gated.reduce((a, b) => a + b, 0) / gated.length)
  return { lufs, peakDb: 20 * Math.log10(Math.max(peak, 1e-9)) }
}

/** Gain that brings a song to the target: loud songs go down freely; quiet ones go up at most 6 dB and never past
 *  1 dB under their peak (ZS Guard rounds whatever remains). */
export function gainFor(m: { lufs: number; peakDb: number }): number {
  let db = TARGET_LUFS - m.lufs
  if (db > 0) db = Math.max(0, Math.min(db, MAX_BOOST_DB, -m.peakDb - 1))
  return Math.pow(10, Math.max(db, -20) / 20)
}
