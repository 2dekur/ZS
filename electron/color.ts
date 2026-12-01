// Cover colour for the dynamic background (pure: tested in scripts/check-algo.ts).

/** Most vivid colour of a BGRA bitmap: the hue family with the most saturated, mid-light pixels, brought to a
 *  visible lightness. null for black-and-white covers (the ZS blue stays). An average would give a muddy grey-brown. */
export function vividColor(px: Uint8Array): [number, number, number] | null {
  const bins = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }))
  for (let i = 0; i + 3 < px.length; i += 4) {
    const b = px[i] / 255, g = px[i + 1] / 255, r = px[i + 2] / 255
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min
    if (d < 0.08 || l < 0.12 || l > 0.9) continue
    const s = d / (1 - Math.abs(2 * l - 1))
    const w = s * s * (1 - Math.abs(l - 0.5))
    const bin = bins[Math.floor(hue(r, g, b) / 30) % 12]
    bin.w += w
    bin.r += r * w
    bin.g += g * w
    bin.b += b * w
  }
  const best = bins.reduce((a, c) => (c.w > a.w ? c : a))
  if (best.w < 0.6) return null
  // Same hue, lightness 0.55 and saturation at least 0.6: bright enough to read on the night background.
  const r = best.r / best.w, g = best.g / best.w, b = best.b / best.w
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
  const s = Math.max(0.6, Math.min(1, (max - min) / (1 - Math.abs(2 * l - 1) || 1)))
  return hsl(hue(r, g, b), s, 0.55)
}

function hue(r: number, g: number, b: number) {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b)
  if (!d) return 0
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return h * 60
}

function hsl(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]
}
