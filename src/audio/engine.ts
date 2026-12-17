import { EQ_BANDS } from '../store/player'
import type { Settings } from '../types'
import { loudnessCompensation } from './zsloudness'
import { GUARD_IN, guardCurve } from './guard'
import { gainFor } from './r128'
import { loudnessOf } from './edges'

// Three decks: the playing one, the next track (armed early: skip = instant switch) and the one just left
// (kept loaded: going back = instant switch). The next track can also crossfade in, or start with no gap.
// Graph: deck.el → source → level (per-track loudness) → fade → compLow → compHigh → dry → out
//                                                                               ↘ preamp → EQ → wet → out
// `gain`: the song's volume level, fixed when it starts (a level that changed mid-song would be heard).
interface Deck { el: HTMLAudioElement; level: GainNode; fade: GainNode; id: string | null; requested: string; quality: string; gain: number; seekCleanup?: () => void }

const FORWARDED = ['timeupdate', 'progress', 'durationchange', 'emptied', 'playing', 'waiting', 'ended', 'error', 'loadedmetadata', 'pause', 'seeked'] as const

/** Events from whichever deck is playing (the Player and controller listen here). */
export const events = new EventTarget()

const els = [new Audio(), new Audio(), new Audio()]
for (const el of els) {
  el.crossOrigin = 'anonymous'
  el.preload = 'auto'
}
let decks: Deck[] = []
let active = 0
let retired: number | null = null // deck that played just before the current one
for (const [i, el] of els.entries()) {
  for (const type of FORWARDED) el.addEventListener(type, () => { if (i === active) events.dispatchEvent(new Event(type)) })
}

/** The element currently playing (for currentTime, duration, buffered). */
export const current = () => els[active]
/** The rate the sound card plays at (0 before the first song). */
export const outputRate = () => ctx?.sampleRate ?? 0
/** Where the listener is in the song right now: the element's position minus the sound card's delay (measured
 *  ~70 ms on Windows). Lyrics follow this, not the decoder, so a line lights up when it is heard. */
export function heardTime(): number {
  const el = els[active]
  const delay = ctx ? (ctx.baseLatency || 0) + (ctx.outputLatency || 0) : 0
  return el.paused ? el.currentTime : Math.max(0, el.currentTime - delay)
}

let ctx: AudioContext | null = null
let compLow: BiquadFilterNode
let compHigh: BiquadFilterNode
let dry: GainNode
let wet: GainNode
let preamp: GainNode
let filters: BiquadFilterNode[] = []
// ZS Sound: headphone correction (AutoEQ) between compHigh and the dry/EQ branches.
let hpOut: GainNode
let hpFilters: BiquadFilterNode[] = []
let hpKey = ''
// Output stage: master -> [karaoke] -> [ZS Spatial] -> speakers. A mode that is off is not in the path (no CPU).
let master: GainNode
let guardIn: GainNode
let karaokeOn = false
let routeKey = ''
let karaokeChain: { input: AudioNode; output: AudioNode } | null = null
let spatialChain: { input: AudioNode; output: AudioNode } | null = null
const HP_TYPE = { LSC: 'lowshelf', PK: 'peaking', HSC: 'highshelf' } as const
let wetConnected = false
let bypassToken = 0
let settings: Settings | null = null
let uiVolume = 1
let fadeTimer: ReturnType<typeof setTimeout> | undefined
let idleTimer: ReturnType<typeof setTimeout> | undefined
const levels = new Map<string, number>()

const RAMP = 0.015
// Same formula as loudnessGain() in electron/zsquality.ts.
const loudnessGain = (db: number | null | undefined) => (db != null && db > 0 ? Math.pow(10, -db / 20) : 1)
// Zsound's own EBU R128 measure first (same level for streams and files on this PC), YouTube's figure until then.
const levelFor = (id: string) => { const m = loudnessOf(id); return m ? gainFor(m) : levels.get(id) ?? 1 }
const levelOf = (d: Deck) => (settings?.normalize && d.id ? d.gain : 1)
// A deck nobody has heard yet can still take a better level.
const unheard = (d: Deck) => d !== decks[active] || d.el.currentTime < 0.5

function setParam(p: AudioParam, v: number) {
  p.setTargetAtTime(v, ctx!.currentTime, RAMP)
}

function graph(): AudioContext {
  if (ctx) return ctx
  // The sound card's own rate: forcing one (48 kHz) made a 44.1 kHz output convert twice. Now each source is
  // converted once at most, and not at all when it already matches (Opus 48 kHz on a 48 kHz card).
  const c = new AudioContext({ latencyHint: 'playback' })
  // The audio service or the sound driver crashed: Chromium suspends the context and playback freezes for good.
  // Zsound only ever suspends while paused, so a suspend during playback is resumed, which brings the service back.
  c.onstatechange = () => { if (c.state === 'suspended' && !current().paused) void c.resume() }
  compLow = c.createBiquadFilter()
  compLow.type = 'lowshelf'
  compLow.frequency.value = 105
  compHigh = c.createBiquadFilter()
  compHigh.type = 'highshelf'
  compHigh.frequency.value = 9000
  dry = c.createGain()
  wet = c.createGain()
  wet.gain.value = 0
  preamp = c.createGain()
  hpOut = c.createGain()
  filters = EQ_BANDS.map((freq, i) => {
    const f = c.createBiquadFilter()
    f.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking'
    f.frequency.value = freq
    f.Q.value = 1
    return f
  })
  decks = els.map((el, i) => {
    const level = c.createGain()
    const fade = c.createGain()
    fade.gain.value = i === active ? 1 : 0
    c.createMediaElementSource(el).connect(level)
    level.connect(fade)
    fade.connect(compLow)
    return { el, level, fade, id: null, requested: '', quality: '', gain: 1 }
  })
  compLow.connect(compHigh)
  compHigh.connect(hpOut)
  hpOut.connect(dry)
  master = c.createGain()
  guardIn = c.createGain()
  guardIn.gain.value = GUARD_IN
  const shaper = c.createWaveShaper()
  shaper.curve = guardCurve()
  shaper.oversample = 'none' // the identity part must stay bit-exact; oversampling would add filters to everything
  guardIn.connect(shaper)
  shaper.connect(c.destination)
  dry.connect(master)
  preamp.connect(filters[0])
  filters.slice(1).forEach((f, i) => filters[i].connect(f))
  filters[filters.length - 1].connect(wet)
  wet.connect(master)
  ctx = c
  apply()
  return c
}

function apply() {
  if (!ctx || !settings) return
  const eqOn = settings.eqEnabled
  const gains = eqOn ? settings.eq : EQ_BANDS.map(() => 0)
  applyHeadphone()
  route()
  if (eqOn && !wetConnected) {
    hpOut.connect(preamp)
    wetConnected = true
  }
  for (const d of decks) setParam(d.level.gain, levelOf(d))
  const comp = decks[active]?.quality === 'zs' && settings.zsLoudness !== false ? loudnessCompensation(uiVolume) : { bass: 0, treble: 0 }
  setParam(compLow.gain, comp.bass)
  setParam(compHigh.gain, comp.treble)
  filters.forEach((f, i) => setParam(f.gain, gains[i] ?? 0))
  // Lower the input by the biggest boost so EQ never clips.
  setParam(preamp.gain, Math.pow(10, -Math.max(0, ...gains) / 20))
  setParam(dry.gain, eqOn ? 0 : 1)
  setParam(wet.gain, eqOn ? 1 : 0)
  if (!eqOn && wetConnected) {
    // Drop the EQ branch once its fade-out is done so it costs no CPU.
    const token = ++bypassToken
    setTimeout(() => {
      if (token !== bypassToken || settings?.eqEnabled || !wetConnected) return
      hpOut.disconnect(preamp)
      wetConnected = false
    }, 120)
  }
}

// Rebuilds the correction chain only when the chosen headphones change.
function applyHeadphone() {
  const hp = settings?.headphone ?? null
  const key = hp ? JSON.stringify(hp) : ''
  if (!ctx || key === hpKey) return
  hpKey = key
  compHigh.disconnect()
  for (const f of hpFilters) f.disconnect()
  hpFilters = (hp?.filters ?? []).slice(0, 10).map((p) => {
    const f = ctx!.createBiquadFilter()
    f.type = HP_TYPE[p.type] ?? 'peaking'
    f.frequency.value = p.fc
    f.gain.value = p.gain
    f.Q.value = p.q
    return f
  })
  let node: AudioNode = compHigh
  for (const f of hpFilters) { node.connect(f); node = f }
  node.connect(hpOut)
  // AutoEQ's preamp keeps the boosts from clipping.
  hpOut.gain.value = hp ? Math.pow(10, Math.min(0, hp.preamp) / 20) : 1
}

/** Karaoke: L-R cancels what is mixed in the centre (usually the voice); the bass under 180 Hz is kept. */
function vocalCut(c: AudioContext) {
  const split = c.createChannelSplitter(2)
  const merge = c.createChannelMerger(2)
  const side = c.createGain()
  const invert = c.createGain()
  invert.gain.value = -1
  split.connect(side, 0)
  split.connect(invert, 1)
  invert.connect(side)
  const high = c.createBiquadFilter()
  high.type = 'highpass'
  high.frequency.value = 180
  side.connect(high)
  const mid = c.createGain()
  mid.gain.value = 0.5
  split.connect(mid, 0)
  split.connect(mid, 1)
  const low = c.createBiquadFilter()
  low.type = 'lowpass'
  low.frequency.value = 180
  mid.connect(low)
  const out = c.createGain()
  high.connect(out)
  low.connect(out)
  out.connect(merge, 0, 0)
  out.connect(merge, 0, 1)
  return { input: split, output: merge }
}

/** ZS Spatial: a little of each side, low-passed and delayed ~0.25 ms, reaches the other ear (like speakers in front). */
function crossfeed(c: AudioContext) {
  const split = c.createChannelSplitter(2)
  const merge = c.createChannelMerger(2)
  for (const ch of [0, 1]) {
    const direct = c.createGain()
    direct.gain.value = 0.85
    split.connect(direct, ch)
    direct.connect(merge, 0, ch)
    const lp = c.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 700
    const delay = c.createDelay(0.01)
    delay.delayTime.value = 0.00025
    const cross = c.createGain()
    cross.gain.value = 0.35
    split.connect(lp, ch)
    lp.connect(delay).connect(cross).connect(merge, 0, 1 - ch)
  }
  return { input: split, output: merge }
}

function route() {
  const key = `${karaokeOn}:${settings?.spatial === true}`
  if (!ctx || key === routeKey) return
  routeKey = key
  master.disconnect()
  karaokeChain?.output.disconnect()
  spatialChain?.output.disconnect()
  let node: AudioNode = master
  if (karaokeOn) {
    karaokeChain ??= vocalCut(ctx)
    node.connect(karaokeChain.input)
    node = karaokeChain.output
  }
  if (settings?.spatial) {
    spatialChain ??= crossfeed(ctx)
    node.connect(spatialChain.input)
    node = spatialChain.output
  }
  // ZS Guard last: identical below -1 dBFS, peaks above full scale rounded instead of cut flat by the sound card.
  node.connect(guardIn)
}

export function setKaraoke(on: boolean) {
  karaokeOn = on
  route()
}

export function applySettings(s: Settings) {
  settings = s
  apply()
}

// Called when the main process reports a track's stream (quality + measured loudness).
export function setStreamMeta(id: string, meta: { quality: string; loudnessDb: number | null } | null) {
  if (!meta) return
  levels.set(id, loudnessGain(meta.loudnessDb))
  for (const d of decks) if (d.id === id) {
    d.quality = meta.quality
    if (unheard(d)) d.gain = levelFor(id)
  }
  apply()
}

/** A song's loudness was just measured: decks holding it that nobody has heard yet take the new level. */
export function refreshLevel(id: string) {
  let changed = false
  for (const d of decks) if (d.id === id && unheard(d)) { d.gain = levelFor(id); changed = true }
  if (changed) apply()
}

let loads = 0 // makes each load's address its own: a song loaded again may come from another source
function prepareDeck(d: Deck, videoId: string, quality: string, startAt: number) {
  d.seekCleanup?.()
  d.seekCleanup = undefined
  d.id = videoId
  d.requested = quality
  d.quality = quality === 'auto' ? 'zs' : quality
  d.gain = levelFor(videoId)
  if (ctx) d.level.gain.value = levelOf(d)
  const token = ++loads
  d.el.src = `zsa://stream/${videoId}?q=${quality}&n=${token}`
  d.el.playbackRate = d.el.defaultPlaybackRate
  if (startAt > 0) {
    const onMeta = () => {
      d.seekCleanup = undefined
      if (d.id === videoId) d.el.currentTime = startAt
    }
    d.el.addEventListener('loadedmetadata', onMeta, { once: true })
    d.seekCleanup = () => d.el.removeEventListener('loadedmetadata', onMeta)
  }
}

/** Loads a track on the playing deck (normal play, skip, quality change). */
export function load(videoId: string, quality: string, startAt = 0) {
  graph()
  clearTimeout(fadeTimer)
  // A different track goes on a free deck; the one we leave stays loaded as "previous".
  if (decks[active].id && decks[active].id !== videoId) {
    const free = decks.findIndex((_, i) => i !== active && i !== retired)
    retired = active
    active = free
  }
  for (const [i, d] of decks.entries()) {
    if (i === active) continue
    d.el.pause()
    d.fade.gain.cancelScheduledValues(0)
    d.fade.gain.value = 0
  }
  decks[active].fade.gain.cancelScheduledValues(0)
  decks[active].fade.gain.value = 1
  prepareDeck(decks[active], videoId, quality, startAt)
}

/** Loads the upcoming track on the idle deck, paused, so the handoff is instant. */
export function arm(videoId: string, quality: string) {
  graph()
  if (deckOf(videoId, quality) !== null) return
  // Never the playing deck, and keep the previous track loaded when we can.
  const free = decks.findIndex((_, i) => i !== active && i !== retired)
  const idle = decks[free]
  idle.el.pause()
  prepareDeck(idle, videoId, quality, 0)
}

/** A non-playing deck already holding this track (armed next, or the one just left). */
function deckOf(videoId: string, quality?: string): number | null {
  const i = decks.findIndex((d, k) => k !== active && d.id === videoId && (!quality || d.requested === quality) && d.el.src)
  return i < 0 ? null : i
}
/** Empties the waiting decks that hold this song: what they were reading stopped. */
export function drop(videoId: string) {
  for (const [i, d] of decks.entries()) {
    if (i === active || d.id !== videoId) continue
    d.seekCleanup?.()
    d.seekCleanup = undefined
    d.id = null
    d.el.removeAttribute('src')
    d.el.load()
  }
}
export const has = (videoId: string, quality?: string) => deckOf(videoId, quality) !== null

/** Switches to the deck holding `videoId` (from `startAt`): crossfades over `seconds` (equal power), or cuts with no gap at 0. */
export async function handoff(seconds: number, videoId: string, startAt = 0, quality?: string) {
  const c = graph()
  const target = deckOf(videoId, quality)
  if (target === null) throw new Error('not loaded')
  const fromIndex = active
  const from = decks[active]
  const to = decks[target]
  const now = c.currentTime
  for (const [i, d] of decks.entries()) {
    if (i !== target && i !== fromIndex) {
      d.el.pause()
      d.fade.gain.cancelScheduledValues(0)
      d.fade.gain.setValueAtTime(0, now)
    }
  }
  active = target
  retired = fromIndex
  to.seekCleanup?.()
  to.seekCleanup = undefined
  if (to.el.readyState >= 1) {
    if (Math.abs(to.el.currentTime - startAt) > 0.1) to.el.currentTime = startAt
  } else if (startAt > 0) {
    const onMeta = () => {
      to.seekCleanup = undefined
      if (to.id === videoId) to.el.currentTime = startAt
    }
    to.el.addEventListener('loadedmetadata', onMeta, { once: true })
    to.seekCleanup = () => to.el.removeEventListener('loadedmetadata', onMeta)
  }
  const start = from.fade.gain.value
  from.fade.gain.cancelScheduledValues(0)
  to.fade.gain.cancelScheduledValues(0)
  if (seconds > 0.05) {
    const steps = 64
    const fadeIn = new Float32Array(steps)
    const fadeOut = new Float32Array(steps)
    for (let i = 0; i < steps; i++) {
      const x = i / (steps - 1)
      fadeIn[i] = Math.sin((x * Math.PI) / 2)
      fadeOut[i] = Math.cos((x * Math.PI) / 2) * start
    }
    to.fade.gain.setValueCurveAtTime(fadeIn, now, seconds)
    from.fade.gain.setValueCurveAtTime(fadeOut, now, seconds)
  } else {
    to.fade.gain.setValueAtTime(1, now)
    from.fade.gain.setValueAtTime(0, now)
  }
  for (const type of ['durationchange', 'timeupdate'] as const) events.dispatchEvent(new Event(type))
  clearTimeout(idleTimer)
  try {
    await c.resume()
    await to.el.play()
  } catch (err) {
    active = fromIndex
    retired = null
    const revertAt = c.currentTime
    to.fade.gain.cancelScheduledValues(0)
    from.fade.gain.cancelScheduledValues(0)
    to.fade.gain.setValueAtTime(0, revertAt)
    from.fade.gain.setValueAtTime(1, revertAt)
    throw err
  }
  apply()
  clearTimeout(fadeTimer)
  // The deck we left stays loaded (paused) so going back is instant. A hard cut stops it right away.
  if (seconds <= 0.05) from.el.pause()
  else fadeTimer = setTimeout(() => from.el.pause(), seconds * 1000 + 200)
}

export function unload() {
  for (const d of decks) {
    d.seekCleanup?.()
    d.seekCleanup = undefined
    d.id = null
  }
  for (const el of els) {
    el.removeAttribute('src')
    el.load()
  }
}

// Build the graph at launch but keep it suspended: first play skips AudioContext setup, idle costs no CPU.
export function prepare() {
  void graph().suspend()
}

export async function play() {
  clearTimeout(idleTimer)
  await graph().resume()
  await current().play()
}

// Release the audio device after a while on pause so an idle Zsound uses no CPU.
export function pause() {
  for (const el of els) el.pause()
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => { if (current().paused) void ctx?.suspend() }, 15_000)
}

// Playback speed on both decks; the browser keeps the pitch natural.
export function setSpeed(rate: number) {
  for (const el of els) {
    el.defaultPlaybackRate = rate
    el.playbackRate = rate
  }
}

/** Sleep timer: fades the music out over `seconds`, then pauses. */
export async function fadeOutAndPause(seconds = 6) {
  if (!ctx) return pause()
  const fade = decks[active].fade.gain
  fade.cancelScheduledValues(ctx.currentTime)
  fade.setValueAtTime(fade.value, ctx.currentTime)
  fade.linearRampToValueAtTime(0, ctx.currentTime + seconds)
  await new Promise((r) => setTimeout(r, seconds * 1000))
  pause()
  fade.cancelScheduledValues(ctx.currentTime)
  fade.setValueAtTime(1, ctx.currentTime)
}

export function setVolume(volume: number, muted: boolean) {
  uiVolume = volume
  for (const el of els) el.volume = muted ? 0 : volume * volume
  apply()
}
