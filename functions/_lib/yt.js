// YouTube Music (InnerTube) for Zsound mobile, ported from the desktop electron/ytmusic.ts and electron/zsengine.ts.
// Runs in Cloudflare Pages Functions because Safari's CORS rules block music.youtube.com. Sends only the search text
// or video id, never anything about the phone.

const MUSIC = 'https://music.youtube.com/youtubei/v1/'
const SONGS_ONLY = 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D'
const WEB = { clientName: 'WEB_REMIX', clientVersion: '1.20260707.12.00', hl: 'fr', gl: 'FR' }
// shortcut: visitor id lives per isolate only, re-fetched on cold start; move to KV if YouTube starts rate-limiting it.
let visitorData = null

const call = (endpoint, body) => callQuery(endpoint, body, '')

async function callQuery(endpoint, body, query) {
  const res = await fetch(`${MUSIC}${endpoint}?prettyPrint=false${query}`, {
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

const browseId = (r) => r?.navigationEndpoint?.browseEndpoint?.browseId
const thumbs = (r) => hiRes(r?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? r?.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails)
const artistOf = (rs, fallback) => {
  const names = bylineArtists(rs)
  const ids = rs.filter(isArtist).map(browseId)
  return { artist: names.length ? names.join(', ') : fallback || 'Inconnu', artistId: ids[0] || undefined }
}

export function parseListItem(it, fb = {}) {
  const id = it?.playlistItemData?.videoId
    ?? it?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId
  if (!id) return null
  const cols = (it.flexColumns ?? []).map((c) => c.musicResponsiveListItemFlexColumnRenderer?.text)
  const meta = cols.slice(1).flatMap(runs)
  const fixed = runs(it.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text)
  const artistCol = cols.slice(1).map(runs).find((rs) => rs.some(isArtist)) ?? []
  const firstMeta = runs(cols[1]).find((r) => !isSeparator(r.text) && !DURATION.test(r.text))?.text
  const albumRun = meta.find((r) => pageType(r) === 'MUSIC_PAGE_TYPE_ALBUM')
  const dur = [...meta, ...fixed].map((r) => r.text).find((t) => DURATION.test(t))
  const a = artistOf(artistCol, firstMeta ?? fb.artist)
  return {
    id,
    title: text(cols[0]) || 'Inconnu',
    artist: a.artist,
    artistId: a.artistId ?? fb.artistId,
    album: albumRun?.text ?? fb.album ?? '',
    albumId: browseId(albumRun) ?? fb.albumId,
    duration: parseDuration(dur),
    thumbnail: thumbs(it) || fb.thumbnail || '',
  }
}

function parsePanelItem(v) {
  if (!v?.videoId) return null
  const by = runs(v.longBylineText)
  const albumRun = by.find((r) => pageType(r) === 'MUSIC_PAGE_TYPE_ALBUM')
  return {
    id: v.videoId,
    title: text(v.title) || 'Inconnu',
    ...artistOf(by, by[0]?.text),
    album: albumRun?.text ?? '',
    albumId: browseId(albumRun),
    duration: parseDuration(text(v.lengthText)),
    thumbnail: hiRes(v.thumbnail?.thumbnails),
  }
}

// kind: what the collection opens as in the app (album, playlist, artist).
const kindOf = (id) => (id?.startsWith('MPRE') ? 'album' : id?.startsWith('UC') ? 'artist' : id?.startsWith('VL') ? 'playlist' : null)

const toCollection = (it) => {
  const id = browseId(it) ?? ''
  return {
    id,
    kind: kindOf(id),
    title: text(it.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text) || text(it.title),
    subtitle: text(it.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text) || text(it.subtitle),
    thumbnail: thumbs(it),
  }
}

function parseShelf(c) {
  const title = text(c?.header?.musicCarouselShelfBasicHeaderRenderer?.title)
  if (!title) return null
  const tracks = []
  const collections = []
  for (const item of c.contents ?? []) {
    if (item.musicResponsiveListItemRenderer) {
      const t = parseListItem(item.musicResponsiveListItemRenderer)
      if (t) tracks.push(t)
      continue
    }
    const r = item.musicTwoRowItemRenderer
    if (!r) continue
    const thumbnail = thumbs(r)
    const videoId = r.navigationEndpoint?.watchEndpoint?.videoId
    const sub = runs(r.subtitle)
    if (videoId) {
      tracks.push({ id: videoId, title: text(r.title), ...artistOf(sub, text(r.subtitle)), album: '', duration: 0, thumbnail })
      continue
    }
    const id = browseId(r)
    if (kindOf(id)) collections.push({ id, kind: kindOf(id), title: text(r.title), subtitle: text(r.subtitle), thumbnail })
  }
  return tracks.length || collections.length ? { title, tracks, collections } : null
}

const sectionsOf = (j) => j.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? []

export async function search(query) {
  const j = await call('search', { query, params: SONGS_ONLY })
  const sections = j.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? []
  return sections
    .flatMap((s) => s.musicShelfRenderer?.contents ?? [])
    .map((c) => parseListItem(c.musicResponsiveListItemRenderer))
    .filter(Boolean)
}

/** Unfiltered search: top result, artists, albums, playlists (songs come from search()). */
export async function searchAll(query) {
  const out = { top: null, artists: [], albums: [], playlists: [] }
  const j = await call('search', { query })
  for (const s of j.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? []) {
    const card = s.musicCardShelfRenderer
    const cardId = browseId(card?.title?.runs?.[0])
    if (card && cardId) {
      out.top = { ...toCollection(card), id: cardId, kind: kindOf(cardId), title: text(card.title) }
      continue
    }
    for (const c of s.itemSectionRenderer?.contents ?? s.musicShelfRenderer?.contents ?? []) {
      const it = c.musicResponsiveListItemRenderer
      const type = it && pageType(it)
      if (type === 'MUSIC_PAGE_TYPE_ARTIST') out.artists.push(toCollection(it))
      else if (type === 'MUSIC_PAGE_TYPE_ALBUM') out.albums.push(toCollection(it))
      else if (type === 'MUSIC_PAGE_TYPE_PLAYLIST') out.playlists.push(toCollection(it))
    }
  }
  return out
}

export async function suggestions(input) {
  const j = await call('music/get_search_suggestions', { input })
  return (j.contents?.[0]?.searchSuggestionsSectionRenderer?.contents ?? [])
    .map((c) => c.searchSuggestionRenderer?.navigationEndpoint?.searchEndpoint?.query)
    .filter(Boolean)
    .slice(0, 6)
}

export async function home() {
  const first = await call('browse', { browseId: 'FEmusic_home' })
  let section = first.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer
  const contents = [...(section?.contents ?? [])]
  for (let i = 0; i < 3; i++) {
    const token = section?.continuations?.[0]?.nextContinuationData?.continuation
    if (!token) break
    const more = await callQuery('browse', {}, `&ctoken=${token}&continuation=${token}&type=next`).catch(() => null)
    section = more?.continuationContents?.sectionListContinuation
    contents.push(...(section?.contents ?? []))
  }
  return contents.map((c) => parseShelf(c.musicCarouselShelfRenderer)).filter(Boolean)
}

/** Album (MPRE…) or playlist (VL…): header and tracks, following up to `pages` continuations of ~100 tracks. */
export async function collection(id, pages = 2) {
  const j = await call('browse', { browseId: id })
  const two = j.contents?.twoColumnBrowseResultsRenderer
  const head = two?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicResponsiveHeaderRenderer
  const title = text(head?.title)
  const artist = text(head?.straplineTextOne)
  const artistId = browseId(runs(head?.straplineTextOne)[0])
  const thumbnail = hiRes(head?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails)
  const shelf = two?.secondaryContents?.sectionListRenderer?.contents?.[0]
  const items = [...((shelf?.musicShelfRenderer ?? shelf?.musicPlaylistShelfRenderer)?.contents ?? [])]
  for (let page = 0; page < pages; page++) {
    const token = items.at(-1)?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token
    if (!token) break
    items.pop()
    const more = await call('browse', { continuation: token }).catch(() => null)
    items.push(...(more?.onResponseReceivedActions?.[0]?.appendContinuationItemsAction?.continuationItems ?? []))
  }
  const isAlbum = id.startsWith('MPRE')
  const tracks = items
    .map((c) => parseListItem(c.musicResponsiveListItemRenderer, {
      thumbnail, artist: artist || undefined, artistId, album: isAlbum ? title : undefined, albumId: isAlbum ? id : undefined,
    }))
    .filter(Boolean)
  return { id, kind: kindOf(id), title, artist, artistId, subtitle: text(head?.subtitle), thumbnail, tracks }
}

export async function artist(id) {
  const j = await call('browse', { browseId: id })
  const head = j.header?.musicImmersiveHeaderRenderer ?? j.header?.musicVisualHeaderRenderer
  const name = text(head?.title)
  const watch = head?.startRadioButton?.buttonRenderer?.navigationEndpoint?.watchEndpoint
  const sections = sectionsOf(j)
  const songs = sections.find((s) => s.musicShelfRenderer)?.musicShelfRenderer
  return {
    id,
    kind: 'artist',
    name,
    subtitle: text(head?.subscriptionButton?.subscribeButtonRenderer?.subscriberCountText),
    thumbnail: hiRes(head?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails).replace('=w544-h544', '=w1080-h1080'),
    radio: watch?.videoId && watch?.playlistId ? { videoId: watch.videoId, playlistId: watch.playlistId } : null,
    topSongs: (songs?.contents ?? []).map((c) => parseListItem(c.musicResponsiveListItemRenderer, { artist: name, artistId: id })).filter(Boolean),
    shelves: sections.map((s) => parseShelf(s.musicCarouselShelfRenderer)).filter(Boolean),
  }
}

export async function moods() {
  const j = await call('browse', { browseId: 'FEmusic_moods_and_genres' })
  return sectionsOf(j).map((g) => ({
    title: text(g.gridRenderer?.header?.gridHeaderRenderer?.title),
    items: (g.gridRenderer?.items ?? []).map((i) => i.musicNavigationButtonRenderer).filter(Boolean).map((b) => ({
      title: text(b.buttonText),
      params: b.clickCommand?.browseEndpoint?.params ?? '',
      color: `#${((Number(b.solid?.leftStripeColor) || 0x2a5bf0) & 0xffffff).toString(16).padStart(6, '0')}`,
    })),
  })).filter((g) => g.items.length)
}

export async function mood(params) {
  const j = await call('browse', { browseId: 'FEmusic_moods_and_genres_category', params })
  return sectionsOf(j).map((s) => {
    if (s.musicCarouselShelfRenderer) return parseShelf(s.musicCarouselShelfRenderer)
    const grid = s.gridRenderer
    return grid ? parseShelf({ header: { musicCarouselShelfBasicHeaderRenderer: { title: grid.header?.gridHeaderRenderer?.title } }, contents: grid.items }) : null
  }).filter(Boolean)
}

/** Songs that follow a track (its radio), or an artist radio when a playlistId (RDEM…) is given. */
export async function radio(videoId, playlistId = `RDAMVM${videoId}`) {
  const j = await call('next', { videoId, playlistId, isAudioOnly: true })
  const tabs = j.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs ?? []
  const items = tabs[0]?.tabRenderer?.content?.musicQueueRenderer?.content?.playlistPanelRenderer?.contents ?? []
  return items.map((c) => parsePanelItem(c.playlistPanelVideoRenderer)).filter(Boolean).filter((t) => t.id !== videoId || playlistId.startsWith('RDEM'))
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

// Why the last resolve failed (per client), so /api/stream can say it instead of a bare "unplayable".
export let lastResolveError = ''

export async function resolveStream(videoId, quality = 'high') {
  // The backups are for a client with no audio formats. LOGIN_REQUIRED is YouTube's bot check refusing this server:
  // take the no, do not go looking for a client or an exit IP that gets past it.
  const why = []
  let formats = []
  for (const c of [IOS_PRODUCER, VISIONOS, ANDROID_VR]) {
    const visitor = c === IOS_PRODUCER ? undefined : await ensureVisitor()
    formats = await player(c, videoId, visitor).catch((e) => (why.push(e.message), []))
    if (formats.length || why.at(-1)?.includes('LOGIN_REQUIRED')) break
  }
  lastResolveError = formats.length ? '' : why.join('; ')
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
