// ZS Engine: Zsound's own stream resolver. Talks to YouTube's player API directly
// (two parallel ~50 ms requests); yt-dlp is only a last-resort fallback.
import fs from 'fs'
import path from 'path'
import { ensureVisitor, refreshVisitor, locale } from './ytmusic'
import { fallbackFormats, initFallback } from './ytdlp'

export interface AudioFormat {
  itag: number
  url: string
  mime: string
  codec: string
  kbps: number
  sampleRate: number
  size: number
  headers: Record<string, string>
}

export interface Resolved {
  formats: AudioFormat[]
  loudnessDb: number | null
  expires: number
  engine: 'zs' | 'fallback'
}

interface Client { id: number; client: Record<string, string | number> }

// Clients that need neither a PO token nor the JS player (see yt-dlp INNERTUBE_CLIENTS).
// visionos serves Opus 249/250/251 but needs visitorData; ios_producer serves AAC 139/140 + loudness.
const VISIONOS: Client = {
  id: 101,
  client: {
    clientName: 'VISIONOS', clientVersion: '1.02', deviceMake: 'Apple', deviceModel: 'RealityDevice17,1',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
    osName: 'visionOS', osVersion: '26.5.23O471',
  },
}
const IOS_PRODUCER: Client = {
  id: 92,
  client: {
    clientName: 'IOS_PRODUCER', clientVersion: '0.147.945', deviceMake: 'Apple', deviceModel: 'iPhone16,2',
    userAgent: 'com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
    osName: 'iPhone', osVersion: '18.3.2.22D82',
  },
}
// Backup when visionOS refuses a video: same direct Opus links, no PO token, no JS player.
const ANDROID_VR: Client = {
  id: 28,
  client: {
    clientName: 'ANDROID_VR', clientVersion: '1.65.10', deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32,
    userAgent: 'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    osName: 'Android', osVersion: '12L',
  },
}
const ua = (c: Client) => String(c.client.userAgent)

async function player(c: Client, videoId: string, visitorData?: string | null): Promise<any> {
  const { hl, gl } = locale()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': ua(c),
    'X-YouTube-Client-Name': String(c.id),
    'X-YouTube-Client-Version': String(c.client.clientVersion),
    Origin: 'https://www.youtube.com',
  }
  if (visitorData) headers['X-Goog-Visitor-Id'] = visitorData
  const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      context: { client: { ...c.client, hl, gl, ...(visitorData ? { visitorData } : {}) } },
      videoId,
      contentCheckOk: true,
      racyCheckOk: true,
    }),
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) throw new Error(`player ${c.client.clientName} HTTP ${res.status}`)
  return res.json()
}

const playable = (j: any) => j?.playabilityStatus?.status === 'OK'
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export function parseFormats(j: any, userAgent: string): AudioFormat[] {
  return (j?.streamingData?.adaptiveFormats ?? [])
    .filter((f: any) => f.url && String(f.mimeType ?? '').startsWith('audio/'))
    .map((f: any) => {
      const mime = String(f.mimeType)
      return {
        itag: Number(f.itag),
        url: f.url,
        mime: mime.split(';')[0],
        codec: /opus/i.test(mime) ? 'Opus' : /mp4a/i.test(mime) ? 'AAC' : mime.match(/codecs="([^"]+)"/)?.[1] ?? 'unknown',
        kbps: Math.round(Number(f.averageBitrate ?? f.bitrate) / 1000) || 0,
        sampleRate: Number(f.audioSampleRate) || 0,
        size: Number(f.contentLength) || 0,
        headers: { 'User-Agent': userAgent },
      }
    })
}

function expiryOf(formats: { url: string }[]): number {
  const now = Date.now()
  const exps = formats
    .map((f) => { try { return Number(new URL(f.url).searchParams.get('expire')) * 1000 } catch { return 0 } })
    .filter((n) => n > now)
  return (exps.length ? Math.min(...exps) : now + 5 * 3600_000) - 10 * 60_000
}

async function resolveFresh(videoId: string, skipUas?: ReadonlySet<string>): Promise<Resolved | null> {
  let gotHttp = false
  const askPlayer = async (c: Client, v: string | null) => {
    try {
      const j = await player(c, videoId, v)
      gotHttp = true
      return j
    } catch (e) {
      if (/HTTP \d+/.test(String((e as Error)?.message))) gotHttp = true
      return null
    }
  }
  const canUse = (c: Client) => !skipUas?.has(ua(c))
  const wantVis = canUse(VISIONOS)
  const wantIos = canUse(IOS_PRODUCER)
  let visitor = wantVis || canUse(ANDROID_VR) ? await ensureVisitor().catch(() => null) : null
  // IOS_PRODUCER works best without WEB_REMIX visitorData (matches 0.1.71).
  let [vj, ij] = await Promise.all([
    wantVis ? askPlayer(VISIONOS, visitor) : Promise.resolve(null),
    wantIos ? askPlayer(IOS_PRODUCER, null) : Promise.resolve(null),
  ])
  if (vj?.playabilityStatus?.status === 'LOGIN_REQUIRED' && wantVis) {
    visitor = await refreshVisitor().catch(() => null)
    vj = await askPlayer(VISIONOS, visitor)
  }
  let visF = playable(vj) ? parseFormats(vj, ua(VISIONOS)) : []
  let vrF: AudioFormat[] = []
  let triedVr = false
  const hasOpus = (fs: AudioFormat[]) => fs.some((f) => /opus/i.test(f.codec) || /webm/i.test(f.mime))
  if ((!visF.length || !hasOpus(visF)) && canUse(ANDROID_VR)) {
    triedVr = true
    const vr = await askPlayer(ANDROID_VR, visitor)
    if (playable(vr)) vrF = parseFormats(vr, ua(ANDROID_VR))
  }
  const primaryVis = visF.length && hasOpus(visF) ? visF : vrF.length ? vrF : visF
  const iosF = playable(ij) ? parseFormats(ij, ua(IOS_PRODUCER)) : []
  if (!iosF.length && primaryVis.length && !triedVr && canUse(ANDROID_VR)) {
    const vr = await askPlayer(ANDROID_VR, visitor)
    if (playable(vr)) vrF = parseFormats(vr, ua(ANDROID_VR))
  }
  const backupF = iosF.length ? iosF : primaryVis === vrF ? visF : vrF
  // Opus from one client, AAC from the other: when YouTube refuses one, the other still plays.
  const formats = [...primaryVis.filter((f) => !backupF.some((i) => i.itag === f.itag)), ...backupF]
  const loudnessDb = num(ij?.playerConfig?.audioConfig?.loudnessDb) ?? num(vj?.playerConfig?.audioConfig?.loudnessDb)
  if (formats.length) return { formats, loudnessDb, expires: expiryOf(formats), engine: 'zs' }

  // Do not spawn yt-dlp when the PC has no network connection.
  if (!gotHttp) return null
  const fb = await fallbackFormats(videoId)
  if (fb?.length) return { formats: fb, loudnessDb, expires: expiryOf(fb), engine: 'fallback' }
  return null
}

// --- the picture of music videos ---
export interface VideoFormat { itag: number; url: string; height: number; kbps: number; size: number; headers: Record<string, string> }
const videoCache = new Map<string, { formats: VideoFormat[]; expires: number }>()

/** Picture-only H.264 formats up to 1080p, best first (decoded by every graphics card). */
export async function resolveVideo(id: string, force = false): Promise<VideoFormat[]> {
  const hit = videoCache.get(id)
  if (!force && hit && hit.expires > Date.now()) return hit.formats
  const visitor = await ensureVisitor().catch(() => null)
  const ask = async (c: Client) => {
    const j = await player(c, id, visitor)
    const formats: VideoFormat[] = (playable(j) ? j.streamingData?.adaptiveFormats ?? [] : [])
      .filter((f: any) => f.url && /^video\/mp4.*avc1/.test(f.mimeType ?? '') && Number(f.contentLength) > 0)
      // "1080p60" rather than the pixel height: a vertical or very wide video keeps its usual name.
      .map((f: any) => ({ itag: f.itag, url: f.url, height: parseInt(f.qualityLabel) || f.height, kbps: Math.round((f.averageBitrate ?? f.bitrate) / 1000), size: Number(f.contentLength), headers: { 'User-Agent': ua(c) } }))
      .filter((f: VideoFormat) => f.height <= 1080)
      .sort((a: VideoFormat, b: VideoFormat) => b.height - a.height)
    if (!formats.length) throw new Error('no video format')
    return formats
  }
  const formats = await Promise.any([ask(VISIONOS), ask(IOS_PRODUCER), ask(ANDROID_VR)]).catch(() => [])
  if (formats.length) videoCache.set(id, { formats, expires: expiryOf(formats) })
  if (videoCache.size > 50) videoCache.delete(videoCache.keys().next().value!)
  return formats
}

// --- cache (memory + disk) ---
const MAX_CACHE = 500
const cache = new Map<string, Resolved>()
const inflight = new Map<string, Promise<Resolved | null>>()
let cacheFile: string | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null

function remember(id: string, r: Resolved) {
  cache.delete(id)
  cache.set(id, r)
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value as string)
}

function loadCache() {
  if (!cacheFile) return
  try {
    const entries: [string, Resolved][] = JSON.parse(fs.readFileSync(cacheFile, 'utf8'))
    for (const [id, r] of entries) {
      if (Array.isArray(r?.formats) && r.formats.length && r.expires > Date.now()) remember(id, r)
    }
  } catch { /* first run or old format */ }
}

function scheduleSave() {
  if (!cacheFile || saveTimer) return
  const file = cacheFile
  saveTimer = setTimeout(() => {
    saveTimer = null
    const live = [...cache.entries()].filter(([, r]) => r.expires > Date.now())
    const tmp = `${file}.tmp`
    fs.writeFile(tmp, JSON.stringify(live), (err) => {
      if (err) return console.error('[zs-engine] cache write', err.message)
      fs.rename(tmp, file, (e) => { if (e) console.error('[zs-engine] cache rename', e.message) })
    })
  }, 2000)
  saveTimer.unref?.()
}

export function resolve(videoId: string, opts: { force?: boolean; skipUas?: ReadonlySet<string> } = {}): Promise<Resolved | null> {
  const skip = opts.skipUas
  if (skip?.size) {
    return resolveFresh(videoId, skip).catch((e) => {
      console.error('[zs-engine]', videoId, (e as Error).message)
      return null
    })
  }
  const hit = cache.get(videoId)
  if (!opts.force && hit && hit.expires > Date.now()) return Promise.resolve(hit)
  const running = inflight.get(videoId)
  if (!opts.force && running) return running
  const p = resolveFresh(videoId)
    .then((r) => {
      if (r) { remember(videoId, r); scheduleSave() } else cache.delete(videoId)
      return r
    })
    .catch((e) => {
      console.error('[zs-engine]', videoId, (e as Error).message)
      return null
    })
    .finally(() => {
      if (inflight.get(videoId) === p) inflight.delete(videoId)
    })
  inflight.set(videoId, p)
  return p
}

export function prefetch(videoId: string): void {
  void resolve(videoId)
}

export function initEngine(opts: { userData: string; bundledYtdlp: string }): void {
  cacheFile = path.join(opts.userData, 'stream-cache.json')
  loadCache()
  ensureVisitor().catch((e) => console.error('[zs-engine] warmup', (e as Error).message))
  initFallback(opts)
}
