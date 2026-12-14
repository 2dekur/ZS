// YouTube Music (InnerTube) for Zsound mobile, ported from the desktop electron/ytmusic.ts and electron/zsengine.ts.
// Runs in Cloudflare Pages Functions because Safari's CORS rules block music.youtube.com. Sends only the search text
// or video id, never anything about the phone.

const MUSIC = 'https://music.youtube.com/youtubei/v1/'
const SONGS_ONLY = 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D'
const WEB = { clientName: 'WEB_REMIX', clientVersion: '1.20260707.12.00', hl: 'fr', gl: 'FR' }
// shortcut: visitor id lives per isolate only, re-fetched on cold start; move to KV if YouTube starts rate-limiting it.
let visitorData = null

async function call(endpoint, body) {
  const res = await fetch(`${MUSIC}${endpoint}?prettyPrint=false`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://music.youtube.com',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
    },
    body: JSON.stringify({ context: { client: WEB }, ...body }),
  })
  if (!res.ok) throw new Error(`InnerTube ${endpoint} HTTP ${res.status}`)
  const j = await res.json()
  if (j?.responseContext?.visitorData) visitorData = j.responseContext.visitorData
  return j
}

async function ensureVisitor() {
  if (!visitorData) await call('music/get_search_suggestions', { input: 'a' }).catch(() => null)
  return visitorData
}

const runs = (t) => t?.runs ?? []
const text = (t) => runs(t).map((r) => r.text).join('')
const pageType = (r) => r?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType
const DURATION = /^\d+(:\d{2}){1,2}$/
const isSeparator = (s) => ['•', '&', ',', ''].includes(s.trim())
const isArtist = (r) => pageType(r) === 'MUSIC_PAGE_TYPE_ARTIST'

export function parseDuration(s) {
  if (!s || !DURATION.test(s)) return 0
  return s.split(':').reduce((acc, p) => acc * 60 + Number(p), 0)
}

export function hiRes(thumbs) {
  return String(thumbs?.at(-1)?.url ?? '').replace(/=w\d+-h\d+/, '=w544-h544')
}

/** Every artist of a byline, linked or not ("Leto{link} et OG Plugging • Album" is both artists). */
export function bylineArtists(rs) {
  const names = []
  const first = rs.findIndex(isArtist)
  if (first < 0) return names
  let a = first
  while (a > 0 && rs[a - 1].text.trim() !== '•') a--
  let b = first
  while (b < rs.length - 1 && rs[b + 1].text.trim() !== '•') b++
  for (const r of rs.slice(a, b + 1)) {
    if (isArtist(r)) { names.push(r.text.trim()); continue }
    for (const part of String(r.text).split(/\s*(?:,|&|×|\s(?:et|and|x|feat\.?|ft\.?)\s)\s*/i)) {
      if (part.trim()) names.push(part.trim())
    }
  }
  return names
}

export function parseListItem(it) {
  const id = it?.playlistItemData?.videoId
    ?? it?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId
  if (!id) return null
  const cols = (it.flexColumns ?? []).map((c) => c.musicResponsiveListItemFlexColumnRenderer?.text)
  const meta = cols.slice(1).flatMap(runs)
  const fixed = runs(it.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text)
  const artistCol = cols.slice(1).map(runs).find((rs) => rs.some(isArtist)) ?? []
  const firstMeta = runs(cols[1]).find((r) => !isSeparator(r.text) && !DURATION.test(r.text))?.text
  const names = bylineArtists(artistCol)
  const dur = [...meta, ...fixed].map((r) => r.text).find((t) => DURATION.test(t))
  return {
    id,
    title: text(cols[0]) || 'Inconnu',
    artist: names.length ? names.join(', ') : firstMeta ?? 'Inconnu',
    album: meta.find((r) => pageType(r) === 'MUSIC_PAGE_TYPE_ALBUM')?.text ?? '',
    duration: parseDuration(dur),
    thumbnail: hiRes(it.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails),
  }
}

export async function search(query) {
  const j = await call('search', { query, params: SONGS_ONLY })
  const sections = j.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? []
  return sections
    .flatMap((s) => s.musicShelfRenderer?.contents ?? [])
    .map((c) => parseListItem(c.musicResponsiveListItemRenderer))
    .filter(Boolean)
}

// --- streams (from zsengine.ts). IOS_PRODUCER serves AAC 139/140, which Safari plays natively; the other two are
// backups that mostly serve Opus. None needs a PO token or the JS player.
const IOS_PRODUCER = {
  id: 92,
  client: {
    clientName: 'IOS_PRODUCER', clientVersion: '0.147.945', deviceMake: 'Apple', deviceModel: 'iPhone16,2',
    userAgent: 'com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
    osName: 'iPhone', osVersion: '18.3.2.22D82',
  },
}
const VISIONOS = {
  id: 101,
  client: {
    clientName: 'VISIONOS', clientVersion: '1.02', deviceMake: 'Apple', deviceModel: 'RealityDevice17,1',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
    osName: 'visionOS', osVersion: '26.5.23O471',
  },
}
const ANDROID_VR = {
  id: 28,
  client: {
    clientName: 'ANDROID_VR', clientVersion: '1.65.10', deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32,
    userAgent: 'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    osName: 'Android', osVersion: '12L',
  },
}

async function player(c, videoId, visitor) {
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': c.client.userAgent,
    'X-YouTube-Client-Name': String(c.id),
    'X-YouTube-Client-Version': String(c.client.clientVersion),
    Origin: 'https://www.youtube.com',
  }
  if (visitor) headers['X-Goog-Visitor-Id'] = visitor
  const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      context: { client: { ...c.client, hl: WEB.hl, gl: WEB.gl, ...(visitor ? { visitorData: visitor } : {}) } },
      videoId,
      contentCheckOk: true,
      racyCheckOk: true,
    }),
  })
  if (!res.ok) throw new Error(`player ${c.client.clientName} HTTP ${res.status}`)
  const j = await res.json()
  if (j?.playabilityStatus?.status !== 'OK') throw new Error(`player ${c.client.clientName} ${j?.playabilityStatus?.status}`)
  return (j.streamingData?.adaptiveFormats ?? [])
    .filter((f) => f.url && String(f.mimeType ?? '').startsWith('audio/'))
    .map((f) => ({ itag: Number(f.itag), url: f.url, mime: String(f.mimeType).split(';')[0], ua: c.client.userAgent }))
}

// Itags in order of preference per quality: AAC first (every iPhone), Opus only if no AAC came back.
const PREFS = { high: [140, 251, 250, 139, 249], low: [139, 249, 250, 140, 251] }

export async function resolveStream(videoId, quality = 'high') {
  let formats = await player(IOS_PRODUCER, videoId).catch(() => [])
  if (!formats.length) {
    const visitor = await ensureVisitor()
    formats = await player(VISIONOS, videoId, visitor).catch(() => player(ANDROID_VR, videoId, visitor)).catch(() => [])
  }
  for (const itag of PREFS[quality] ?? PREFS.high) {
    const f = formats.find((x) => x.itag === itag)
    if (f) return f
  }
  return formats[0] ?? null
}

// Only YouTube's own media hosts may go through the audio relay, so it is not an open proxy.
export function isGoogleVideo(u) {
  try {
    const url = new URL(u)
    return url.protocol === 'https:' && /^[a-z0-9-]+\.googlevideo\.com$/.test(url.hostname)
  } catch {
    return false
  }
}

export const VIDEO_ID = /^[\w-]{11}$/

export const json = (data, status = 200, maxAge = 0) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store' },
  })
