// ZS Sound: correction curves for your headphones, from AutoEQ (open measurements of ~9000 models).
// Each profile is a preamp + up to 10 filters; the renderer plays them through Web Audio biquads.

const BASE = 'https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results'
// Best-measured sources first when one model has several profiles.
const RANK = ['oratory1990', 'crinacle', 'Rtings', 'Innerfidelity', 'HypetheSonics', 'Super Review', 'Headphone.com Legacy']

export interface Entry { name: string; path: string; source: string }
export interface Filter { type: 'LSC' | 'PK' | 'HSC'; fc: number; gain: number; q: number }
export interface HeadphoneEq { name: string; source: string; preamp: number; filters: Filter[] }

// Plain fetch: GitHub raw files need nothing special, and this module stays testable outside Electron.
const httpFetch = fetch

/** INDEX.md lines -> one entry per model, keeping the best-ranked source. */
export function parseIndex(md: string): Entry[] {
  const best = new Map<string, Entry>()
  const rank = (s: string) => { const i = RANK.indexOf(s); return i < 0 ? RANK.length : i }
  for (const line of md.split('\n')) {
    const m = line.match(/^- \[(.+?)\]\(\.\/(.+)\) by (.+?)(?: on .*)?\s*$/)
    if (!m) continue
    const e = { name: m[1], path: m[2], source: m[3] }
    const cur = best.get(e.name)
    if (!cur || rank(e.source) < rank(cur.source)) best.set(e.name, e)
  }
  return [...best.values()]
}

/** "Preamp: -6.1 dB" + "Filter 1: ON PK Fc 143 Hz Gain -5.2 dB Q 1.10" lines. */
export function parseParametric(txt: string): { preamp: number; filters: Filter[] } {
  const preamp = Number(txt.match(/Preamp:\s*(-?[\d.]+)\s*dB/i)?.[1] ?? 0)
  const filters: Filter[] = []
  for (const m of txt.matchAll(/Filter\s+\d+:\s*ON\s+(LSC|PK|HSC)\s+Fc\s+([\d.]+)\s*Hz\s+Gain\s+(-?[\d.]+)\s*dB\s+Q\s+([\d.]+)/gi)) {
    const f = { type: m[1].toUpperCase() as Filter['type'], fc: Number(m[2]), gain: Number(m[3]), q: Number(m[4]) }
    // Sane ranges only: this text comes from the network.
    if (f.fc >= 10 && f.fc <= 22000 && Math.abs(f.gain) <= 24 && f.q > 0 && f.q <= 20) filters.push(f)
  }
  return { preamp: Number.isFinite(preamp) ? Math.max(-30, Math.min(0, preamp)) : 0, filters: filters.slice(0, 10) }
}

let index: Promise<Entry[]> | null = null
function entries(): Promise<Entry[]> {
  index ??= httpFetch(`${BASE}/INDEX.md`, { signal: AbortSignal.timeout(15000) })
    .then((r) => { if (!r.ok) throw new Error(`AutoEQ HTTP ${r.status}`); return r.text() })
    .then(parseIndex)
    .catch((e) => { index = null; throw e })
  return index
}

export async function search(query: string): Promise<Entry[]> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const all = await entries()
  return all
    .filter((e) => words.every((w) => e.name.toLowerCase().includes(w)))
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(words[0])) - Number(!b.name.toLowerCase().startsWith(words[0])) || a.name.length - b.name.length)
    .slice(0, 30)
}

export async function profile(path: string): Promise<HeadphoneEq | null> {
  // Only paths from the index: never an arbitrary URL from the renderer.
  const e = (await entries()).find((x) => x.path === path)
  if (!e) return null
  const r = await httpFetch(`${BASE}/${e.path}/${encodeURIComponent(e.name)}%20ParametricEQ.txt`, { signal: AbortSignal.timeout(10000) })
  if (!r.ok) return null
  const { preamp, filters } = parseParametric(await r.text())
  return filters.length ? { name: e.name, source: e.source, preamp, filters } : null
}
