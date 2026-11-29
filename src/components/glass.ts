// Liquid glass refraction: what scrolls under a floating surface bends at its rounded edges, like a glass lens.
// An SVG displacement map shaped like the element (flat in the middle, a curved bevel at the rim) is applied
// as a backdrop filter. Chromium only (which Electron is); GPU mode only, the lite mode keeps plain glass.
import { useEffect, type RefObject } from 'react'

const NS = 'http://www.w3.org/2000/svg'
let host: SVGSVGElement | null = null
let count = 0

function svgHost() {
  if (host) return host
  host = document.createElementNS(NS, 'svg')
  host.setAttribute('width', '0')
  host.setAttribute('height', '0')
  host.setAttribute('aria-hidden', 'true')
  host.style.position = 'absolute'
  document.body.appendChild(host)
  return host
}

/** Displacement map: R/G = x/y offset (128 = none), pointing inward near the rim with a smooth bevel profile. */
export function displacementMap(w: number, h: number, radius: number, bevel: number): string {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  // CPU canvas: a GPU one would make toDataURL wait for the GPU process (seconds at a cold start).
  const g = c.getContext('2d', { willReadFrequently: true })!
  const img = g.createImageData(w, h)
  const d = img.data
  const cx = w / 2
  const cy = h / 2
  const hx = cx - radius
  const hy = cy - radius
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - cx
      const py = y + 0.5 - cy
      const ax = Math.abs(px) - hx
      const ay = Math.abs(py) - hy
      let dist: number
      let nx = 0
      let ny = 0
      if (ax > 0 && ay > 0) {
        const len = Math.hypot(ax, ay) || 1
        dist = radius - len
        nx = -Math.sign(px) * (ax / len)
        ny = -Math.sign(py) * (ay / len)
      } else if (ax > ay) {
        dist = radius - ax
        nx = -Math.sign(px)
      } else {
        dist = radius - ay
        ny = -Math.sign(py)
      }
      const t = dist >= bevel || dist < 0 ? 0 : 1 - dist / bevel
      const m = t * t * (3 - 2 * t) // smoothstep: strongest right at the rim
      const i = (y * w + x) * 4
      d[i] = 128 + Math.round(127 * m * nx)
      d[i + 1] = 128 + Math.round(127 * m * ny)
      d[i + 2] = 128
      d[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  return c.toDataURL('image/png')
}

/** Adds refraction to an element that already has the `.lg` glass style. Rebuilt only when its size changes. */
export function useLiquidGlass(ref: RefObject<HTMLElement>, { radius = 28, bevel = 22, strength = 36, blur = 16 } = {}) {
  useEffect(() => {
    const el = ref.current
    if (!el || document.documentElement.dataset.anim !== 'full') return
    const id = `zs-lg-${++count}`
    const filter = document.createElementNS(NS, 'filter')
    filter.id = id
    filter.setAttribute('filterUnits', 'userSpaceOnUse')
    filter.setAttribute('color-interpolation-filters', 'sRGB')
    const image = document.createElementNS(NS, 'feImage')
    image.setAttribute('result', 'map')
    image.setAttribute('preserveAspectRatio', 'none')
    const disp = document.createElementNS(NS, 'feDisplacementMap')
    disp.setAttribute('in', 'SourceGraphic')
    disp.setAttribute('in2', 'map')
    disp.setAttribute('scale', String(strength))
    disp.setAttribute('xChannelSelector', 'R')
    disp.setAttribute('yChannelSelector', 'G')
    filter.append(image, disp)
    svgHost().appendChild(filter)

    let size = ''
    let timer: ReturnType<typeof setTimeout> | undefined
    const build = () => {
      const w = Math.round(el.offsetWidth)
      const h = Math.round(el.offsetHeight)
      if (!w || !h || `${w}x${h}` === size) return
      size = `${w}x${h}`
      for (const [k, v] of [['x', 0], ['y', 0], ['width', w], ['height', h]] as const) {
        filter.setAttribute(k, String(v))
        image.setAttribute(k, String(v))
      }
      image.setAttribute('href', displacementMap(w, h, Math.min(radius, h / 2), bevel))
      const value = `url(#${id}) blur(${blur}px) saturate(1.8)`
      el.style.setProperty('backdrop-filter', value)
      el.style.setProperty('-webkit-backdrop-filter', value)
    }
    // After the first paint, when the app is idle: never on the startup path. Plain blur glass until then.
    const idle = requestIdleCallback(build, { timeout: 1500 })
    const ro = new ResizeObserver(() => {
      if (!size) return // the first build is the idle one above
      clearTimeout(timer)
      timer = setTimeout(build, 120)
    })
    ro.observe(el)
    return () => {
      cancelIdleCallback(idle)
      ro.disconnect()
      clearTimeout(timer)
      filter.remove()
      el.style.removeProperty('backdrop-filter')
      el.style.removeProperty('-webkit-backdrop-filter')
    }
  }, [ref, radius, bevel, strength, blur])
}
