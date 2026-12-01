// ZS Guard: loud masters decode with peaks above full scale (measured up to +1.2 dBFS on Opus), and the sound card cuts
// them flat: short harsh clicks. This curve is the exact identity up to -1 dBFS (the music is untouched) and bends
// smoothly above it, so a peak is rounded instead of cut. Pure, tested in scripts/check-algo.ts.

/** Input gain before the curve: a WaveShaper only reads [-1, 1], so the signal enters halved (6 dB of room for peaks). */
export const GUARD_IN = 0.5
const KNEE = 0.891 // -1 dBFS
const CEIL = 0.999

/** Output for an input sample x (full scale = 1). */
export function guard(x: number): number {
  const a = Math.abs(x)
  if (a <= KNEE) return x
  const y = KNEE + (CEIL - KNEE) * Math.tanh((a - KNEE) / (CEIL - KNEE))
  return Math.sign(x) * y
}

/** The WaveShaper curve: point i is the output for the halved input u = -1 + 2i/(n-1). Linear between points, so the
 *  identity part stays exact. */
export function guardCurve(n = 65537): Float32Array<ArrayBuffer> {
  const c = new Float32Array(n)
  for (let i = 0; i < n; i++) c[i] = guard((-1 + (2 * i) / (n - 1)) / GUARD_IN)
  return c
}
