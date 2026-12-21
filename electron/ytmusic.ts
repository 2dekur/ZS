// Zsound's own YouTube Music client (InnerTube). Runs on each user's machine:
// no server, no API key, no shared quota.
import { official, credit } from '../src/audio/official'

export interface Track {
  id: string
  title: string
  artist: string
  artistId?: string
  /** One id per name in `artist` ("A, B"), so each artist opens their own page. */
  artistIds?: string[]
  album: string
  albumId?: string
  duration: number
  thumbnail: string
  /** A file on this PC in a lossless format (FLAC, ALAC, WAV): shown with the Lossless badge. */
  lossless?: boolean
  /** A music video, not the song itself: the song is played instead when YouTube Music has it. */
  video?: boolean
  /** The music video this song took the place of. */
  clip?: string
}

export interface ArtistPage {
  id: string
  name: string
  subtitle: string
  thumbnail: string
  radio: { videoId: string; playlistId: string } | null
  topSongs: Track[]
  topSongsPlaylist?: string
  shelves: Shelf[]
}

export interface Collection {
  id: string
  title: string
  subtitle: string
  thumbnail: string
}

export interface Shelf {
  title: string
  tracks: Track[]
  collections: Collection[]
}

export interface CollectionPage extends Collection {
  tracks: Track[]
}

const BASE = 'https://music.youtube.com/youtubei/v1/'
const SONGS_ONLY = 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D'
const VIDEOS_ONLY = 'EgWKAQIQAWoKEAkQBRAKEAMQBA%3D%3D'
const client = { clientName: 'WEB_REMIX', clientVersion: '1.20260707.12.00', hl: 'en', gl: 'US' }
let visitorData: string | null = null

export function setLocale(hl: string, gl: string) {
  client.hl = hl
  client.gl = gl
}

export function locale() {
  return { hl: client.hl, gl: client.gl }
}

// YouTube's anonymous session id: the ZS Engine needs it to pass the bot check.
export async function ensureVisitor(): Promise<string | null> {
  if (!visitorData) await call('music/get_search_suggestions', { input: 'a' }).catch(() => null)
  return visitorData
}

export async function refreshVisitor(): Promise<string | null> {
  visitorData = null
  return ensureVisitor()
}

async function call(endpoint: string, body: object, query = ''): Promise<any> {
  const res = await fetch(`${BASE}${endpoint}?prettyPrint=false${query}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://music.youtube.com',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
    },
    body: JSON.stringify({ context: { client }, ...body }),
  })
  if (!res.ok) throw new Error(`InnerTube ${endpoint} HTTP ${res.status}`)
  const j: any = await res.json()
  if (j?.responseContext?.visitorData) visitorData = j.responseContext.visitorData
  return j
}

function cached<T>(ttlMs: number, max = 300) {
  const map = new Map<string, { v: T; at: number }>()
  const inflight = new Map<string, Promise<T>>()
  return async (key: string, load: () => Promise<T>): Promise<T> => {
    const hit = map.get(key)
    if (hit && Date.now() - hit.at < ttlMs) return hit.v
    const running = inflight.get(key)
    if (running) return running
    const p = load()
      .then((v) => {
        if (map.size >= max) map.delete(map.keys().next().value as string)
        map.set(key, { v, at: Date.now() })
        return v
      })
      .finally(() => {
        if (inflight.get(key) === p) inflight.delete(key)
      })
    inflight.set(key, p)
    return p
  }
}

const runs = (t: any): any[] => t?.runs ?? []
const text = (t: any): string => runs(t).map((r) => r.text).join('')
const pageType = (r: any): string | undefined =>
  r?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType
const browseId = (r: any): string | undefined => r?.navigationEndpoint?.browseEndpoint?.browseId
const DURATION = /^\d+(:\d{2}){1,2}$/
const isSeparator = (s: string) => ['•', '&', ',', ''].includes(s.trim())

export function parseDuration(s: string | undefined): number {
  if (!s || !DURATION.test(s)) return 0
  return s.split(':').reduce((acc, p) => acc * 60 + Number(p), 0)
}

export function hiRes(thumbs: any[] | undefined): string {
  const url: string = thumbs?.at(-1)?.url ?? ''
  return url.replace(/=w\d+-h\d+/, '=w544-h544')
}

const isArtist = (r: any) => pageType(r) === 'MUSIC_PAGE_TYPE_ARTIST'

/** Every artist of a byline, linked or not: "Leto{link} et OG Plugging • Album • 2:59" is Leto AND OG Plugging (a
 *  featured artist often has no page link). Takes the part around the first artist link, up to the "•" separators,
 *  and splits plain text on the joiners YouTube uses. ids[i] is '' for a name without a link. */
export function bylineArtists(rs: any[]): { names: string[]; ids: string[] } {
  const names: string[] = []
  const ids: string[] = []
  const first = rs.findIndex(isArtist)
  if (first < 0) return { names, ids }
  let a = first
  while (a > 0 && rs[a - 1].text.trim() !== '•') a--
  let b = first
  while (b < rs.length - 1 && rs[b + 1].text.trim() !== '•') b++
  for (const r of rs.slice(a, b + 1)) {
    if (isArtist(r)) { names.push(r.text.trim()); ids.push(browseId(r) ?? ''); continue }
    for (const part of String(r.text).split(/\s*(?:,|&|×|\s(?:et|and|x|feat\.?|ft\.?)\s)\s*/i)) {
      const n = part.trim()
      if (n) { names.push(n); ids.push('') }
    }
  }
  return { names, ids }
}

/** The artist fields of a Track from a byline: "A, B" in `artist`, one id per name when there are several. */
function artistFields(rs: any[], fallback?: string, fallbackId?: string): Pick<Track, 'artist' | 'artistId' | 'artistIds'> {
  const { names, ids } = bylineArtists(rs)
  return {
    artist: names.length ? names.join(', ') : fallback ?? 'Unknown',
    artistId: ids[0] || fallbackId,
    ...(names.length > 1 ? { artistIds: ids } : {}),
  }
}

/** Music videos seen lately (official or uploaded by a user), as YouTube Music labels them. */
export const videos = new Map<string, Track>()
function noteVideo(raw: Track, watchEndpoint: any): Track {
  const t = credit(raw)
  const type = watchEndpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType
  if (type !== 'MUSIC_VIDEO_TYPE_OMV' && type !== 'MUSIC_VIDEO_TYPE_UGC') return t
  t.video = true
  if (t.duration || !videos.has(t.id)) videos.set(t.id, t)
  if (videos.size > 3000) videos.delete(videos.keys().next().value!)
  return t
}

interface Fallback { thumbnail?: string; artist?: string; artistId?: string; album?: string; albumId?: string }

function parseListItem(it: any, fb: Fallback = {}): Track | null {
  const watch = it?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint
  const id = it?.playlistItemData?.videoId ?? watch?.videoId
  if (!id) return null
  const cols: any[] = (it.flexColumns ?? []).map((c: any) => c.musicResponsiveListItemFlexColumnRenderer?.text)
  const meta: any[] = cols.slice(1).flatMap(runs)
  const fixed = runs(it.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text)
  // Artists from the one column that holds them (columns are not "•"-separated from each other).
  const artistCol = cols.slice(1).map(runs).find((rs) => rs.some(isArtist)) ?? []
  const firstMeta = runs(cols[1]).find((r) => !isSeparator(r.text) && !DURATION.test(r.text))?.text
  const albumRun = meta.find((r) => pageType(r) === 'MUSIC_PAGE_TYPE_ALBUM')
  const dur = [...meta, ...fixed].map((r) => r.text).find((t) => DURATION.test(t))
  return noteVideo({
    id,
    title: text(cols[0]) || 'Unknown',
    ...artistFields(artistCol, firstMeta ?? fb.artist, fb.artistId),
    album: albumRun?.text ?? fb.album ?? '',
    albumId: browseId(albumRun) ?? fb.albumId,
    duration: parseDuration(dur),
    thumbnail: hiRes(it.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails) || fb.thumbnail || '',
  }, watch)
}

function parsePanelItem(v: any): Track | null {
  if (!v?.videoId) return null
  const by = runs(v.longBylineText)
  const albumRun = by.find((r) => pageType(r) === 'MUSIC_PAGE_TYPE_ALBUM')
  return noteVideo({
    id: v.videoId,
    title: text(v.title) || 'Unknown',
    ...artistFields(by, by[0]?.text),
    album: albumRun?.text ?? '',
    albumId: browseId(albumRun),
    duration: parseDuration(text(v.lengthText)),
    thumbnail: hiRes(v.thumbnail?.thumbnails),
  }, v.navigationEndpoint?.watchEndpoint)
}

const notNull = <T>(x: T | null): x is T => x !== null

const searchCache = cached<Track[]>(10 * 60_000)
export function search(query: string): Promise<Track[]> {
  const q = query.trim()
  if (!q) return Promise.resolve([])
  return searchCache(`${client.hl}:${client.gl}:${q.toLowerCase()}`, async () => {
    const j = await call('search', { query: q, params: SONGS_ONLY })
    const sections = j.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? []
    const found: Track[] = sections
      .flatMap((s: any) => s.musicShelfRenderer?.contents ?? [])
      .map((c: any) => parseListItem(c.musicResponsiveListItemRenderer))
      .filter(notNull)
    return official(q, found)
  })
}

/** Official music videos only (not the ones listeners upload). */
export async function searchClips(query: string): Promise<Track[]> {
  const j = await call('search', { query, params: VIDEOS_ONLY })
  const sections = j.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? []
  return sections
    .flatMap((s: any) => s.musicShelfRenderer?.contents ?? [])
    .map((c: any) => c.musicResponsiveListItemRenderer)
    .filter((it: any) => JSON.stringify(it?.overlay ?? '').includes('MUSIC_VIDEO_TYPE_OMV'))
    .map((it: any) => parseListItem(it))
    .filter(notNull)
}

const suggestCache = cached<string[]>(30 * 60_000, 500)
export function suggestions(input: string): Promise<string[]> {
  const q = input.trim()
  if (!q) return Promise.resolve([])
  return suggestCache(q.toLowerCase(), async () => {
    const j = await call('music/get_search_suggestions', { input: q })
    return (j.contents?.[0]?.searchSuggestionsSectionRenderer?.contents ?? [])
      .map((c: any) => c.searchSuggestionRenderer?.navigationEndpoint?.searchEndpoint?.query)
      .filter(Boolean)
  })
}

const nextCache = cached<any>(10 * 60_000)
const watchNext = (videoId: string, playlistId = `RDAMVM${videoId}`) =>
  nextCache(`${videoId}:${playlistId}`, () => call('next', { videoId, playlistId, isAudioOnly: true }))
const nextTabs = (j: any): any[] =>
  j.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs ?? []

// Track radio by default; pass an artist radio playlist (RDEM…) for artist radio.
export async function radio(videoId: string, playlistId?: string): Promise<Track[]> {
  const j = await watchNext(videoId, playlistId)
  const items = nextTabs(j)[0]?.tabRenderer?.content?.musicQueueRenderer?.content?.playlistPanelRenderer?.contents ?? []
  return items.map((c: any) => parsePanelItem(c.playlistPanelVideoRenderer)).filter(notNull).filter((t: Track) => t.id !== videoId)
}

/** A song's current details as YouTube Music gives them now (all its artists, featurings included). Same request as
 *  radio() and lyrics(), cached: songs saved by older versions get their artists refreshed when they play. */
export async function trackInfo(videoId: string): Promise<Track | null> {
  const items = nextTabs(await watchNext(videoId))[0]?.tabRenderer?.content?.musicQueueRenderer?.content?.playlistPanelRenderer?.contents ?? []
  const v = items.map((c: any) => c.playlistPanelVideoRenderer).find((x: any) => x?.videoId === videoId)
  return v ? parsePanelItem(v) : null
}

const lyricsCache = cached<string | null>(60 * 60_000)
export function lyrics(videoId: string): Promise<string | null> {
  return lyricsCache(videoId, async () => {
    const tab = nextTabs(await watchNext(videoId)).find(
      (t) => pageType({ navigationEndpoint: t.tabRenderer?.endpoint }) === 'MUSIC_PAGE_TYPE_TRACK_LYRICS',
    )
    const id = tab?.tabRenderer?.endpoint?.browseEndpoint?.browseId
    if (!id) return null
    const j = await call('browse', { browseId: id })
    const shelf = j.contents?.sectionListRenderer?.contents?.[0]?.musicDescriptionShelfRenderer
    const body = text(shelf?.description)
    // The footer is only the provider credit ("Source : LyricFind"), not a lyric line.
    return body?.trim() || null
  })
}

function parseShelf(c: any): Shelf | null {
  const title = text(c?.header?.musicCarouselShelfBasicHeaderRenderer?.title)
  if (!title) return null
  const tracks: Track[] = []
  const collections: Collection[] = []
  for (const item of c.contents ?? []) {
    if (item.musicResponsiveListItemRenderer) {
      const t = parseListItem(item.musicResponsiveListItemRenderer)
      if (t) tracks.push(t)
      continue
    }
    const r = item.musicTwoRowItemRenderer
    if (!r) continue
    const thumbnail = hiRes(r.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails)
    const videoId = r.navigationEndpoint?.watchEndpoint?.videoId
    const sub = runs(r.subtitle)
    if (videoId) {
      tracks.push(noteVideo({ id: videoId, title: text(r.title), ...artistFields(sub, text(r.subtitle)), album: '', duration: 0, thumbnail }, r.navigationEndpoint.watchEndpoint))
      continue
    }
    const id = browseId(r)
    // Playlists (VL…), albums (MPRE…) and artists (UC…) open in the app.
    if (id && (id.startsWith('VL') || id.startsWith('MPRE') || id.startsWith('UC'))) {
      collections.push({ id, title: text(r.title), subtitle: text(r.subtitle), thumbnail })
    }
  }
  return tracks.length || collections.length ? { title, tracks, collections } : null
}

const homeCache = cached<Shelf[]>(20 * 60_000, 4)
export function home(): Promise<Shelf[]> {
  return homeCache(`${client.hl}:${client.gl}`, async () => {
    const first = await call('browse', { browseId: 'FEmusic_home' })
    let section = first.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer
    const contents: any[] = [...(section?.contents ?? [])]
    for (let i = 0; i < 2; i++) {
      const token = section?.continuations?.[0]?.nextContinuationData?.continuation
      if (!token) break
      const more = await call('browse', {}, `&ctoken=${token}&continuation=${token}&type=next`).catch(() => null)
      section = more?.continuationContents?.sectionListContinuation
      contents.push(...(section?.contents ?? []))
    }
    return contents.map((c) => parseShelf(c.musicCarouselShelfRenderer)).filter(notNull)
  })
}

const collectionCache = cached<CollectionPage>(30 * 60_000, 100)
// `pages` extra continuation pages (~100 tracks each): 0 for an instant first screen, 9 for the full list.
export function collection(id: string, pages = 9): Promise<CollectionPage> {
  return collectionCache(`${id}:${pages}`, async () => {
    const j = await call('browse', { browseId: id })
    const two = j.contents?.twoColumnBrowseResultsRenderer
    const head = two?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicResponsiveHeaderRenderer
    const title = text(head?.title)
    const artist = text(head?.straplineTextOne)
    const artistId = browseId(runs(head?.straplineTextOne)[0])
    const thumbnail = hiRes(head?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails)
    const shelf = two?.secondaryContents?.sectionListRenderer?.contents?.[0]
    const items: any[] = [...((shelf?.musicShelfRenderer ?? shelf?.musicPlaylistShelfRenderer)?.contents ?? [])]
    // Long playlists come in pages of ~100: follow continuations up to 1000 tracks.
    for (let page = 0; page < pages && items.length < 1000; page++) {
      const token = items.at(-1)?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token
      if (!token) break
      items.pop()
      const more = await call('browse', { continuation: token }).catch(() => null)
      items.push(...(more?.onResponseReceivedActions?.[0]?.appendContinuationItemsAction?.continuationItems ?? []))
    }
    const isAlbum = id.startsWith('MPRE')
    const tracks = items
      .map((c: any) => parseListItem(c.musicResponsiveListItemRenderer, {
        thumbnail, artist: artist || undefined, artistId, album: isAlbum ? title : undefined, albumId: isAlbum ? id : undefined,
      }))
      .filter(notNull)
    return { id, title, subtitle: [artist, text(head?.subtitle)].filter(Boolean).join(' • '), thumbnail, tracks }
  })
}

export interface SearchAll { top: Collection | null; artists: Collection[]; albums: Collection[]; playlists: Collection[] }

const toCollection = (it: any): Collection => ({
  id: browseId(it) ?? '',
  title: text(it.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text) || text(it.title),
  subtitle: text(it.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text) || text(it.subtitle),
  thumbnail: hiRes(it.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails),
})

// Filtered search for the Artists / Albums / Playlists tabs (the unfiltered one only gives a few of each).
const KIND_PARAMS = {
  artists: 'EgWKAQIgAWoKEAkQBRAKEAMQBA%3D%3D',
  albums: 'EgWKAQIYAWoKEAkQBRAKEAMQBA%3D%3D',
  playlists: 'EgeKAQQoADgBagwQDhAKEAMQBBAJEAU%3D',
}
export type SearchKind = keyof typeof KIND_PARAMS
const searchKindCache = cached<Collection[]>(10 * 60_000)
export function searchKind(query: string, kind: SearchKind): Promise<Collection[]> {
  const q = query.trim()
  if (!q || !KIND_PARAMS[kind]) return Promise.resolve([])
  return searchKindCache(`${client.hl}:${client.gl}:${kind}:${q.toLowerCase()}`, async () => {
    const j = await call('search', { query: q, params: KIND_PARAMS[kind] })
    const sections = j.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? []
    return sections
      .flatMap((s: any) => s.musicShelfRenderer?.contents ?? [])
      .map((c: any) => c.musicResponsiveListItemRenderer && toCollection(c.musicResponsiveListItemRenderer))
      .filter((c: Collection | undefined): c is Collection => !!c?.id)
  })
}

// Unfiltered search: everything mixed in one list; we keep artists, albums and playlists (songs come from search()).
const searchAllCache = cached<SearchAll>(10 * 60_000)
export function searchAll(query: string): Promise<SearchAll> {
  const q = query.trim()
  return searchAllCache(`${client.hl}:${client.gl}:${q.toLowerCase()}`, async () => {
    const out: SearchAll = { top: null, artists: [], albums: [], playlists: [] }
    if (!q) return out
    const j = await call('search', { query: q })
    const sections: any[] = j.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? []
    for (const s of sections) {
      const card = s.musicCardShelfRenderer
      const cardId = browseId(card?.title?.runs?.[0])
      if (card && cardId) {
        out.top = { ...toCollection(card), id: cardId, title: text(card.title) }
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
  })
}

export interface Mood { title: string; params: string; color: string }

const moodsCache = cached<{ title: string; items: Mood[] }[]>(6 * 3600_000, 4)
export function moods() {
  return moodsCache(`${client.hl}:${client.gl}`, async () => {
    const j = await call('browse', { browseId: 'FEmusic_moods_and_genres' })
    const grids: any[] = j.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? []
    return grids.map((g) => ({
      title: text(g.gridRenderer?.header?.gridHeaderRenderer?.title),
      items: (g.gridRenderer?.items ?? []).map((i: any) => i.musicNavigationButtonRenderer).filter(Boolean).map((b: any) => ({
        title: text(b.buttonText),
        params: b.clickCommand?.browseEndpoint?.params ?? '',
        color: `#${((Number(b.solid?.leftStripeColor) || 0x2a5bf0) & 0xffffff).toString(16).padStart(6, '0')}`,
      })),
    })).filter((g) => g.items.length)
  })
}

const moodCache = cached<Shelf[]>(30 * 60_000, 60)
export function mood(params: string): Promise<Shelf[]> {
  return moodCache(`${client.hl}:${params}`, async () => {
    const j = await call('browse', { browseId: 'FEmusic_moods_and_genres_category', params })
    const sections: any[] = j.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? []
    return sections.map((s) => {
      if (s.musicCarouselShelfRenderer) return parseShelf(s.musicCarouselShelfRenderer)
      const grid = s.gridRenderer
      return grid ? parseShelf({ header: { musicCarouselShelfBasicHeaderRenderer: { title: grid.header?.gridHeaderRenderer?.title } }, contents: grid.items }) : null
    }).filter(notNull)
  })
}

const artistCache = cached<ArtistPage>(30 * 60_000, 50)
export function artist(id: string): Promise<ArtistPage> {
  return artistCache(`${client.hl}:${id}`, async () => {
    const j = await call('browse', { browseId: id })
    const head = j.header?.musicImmersiveHeaderRenderer ?? j.header?.musicVisualHeaderRenderer
    const name = text(head?.title)
    const thumbnail = hiRes(head?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails)
    const watch = head?.startRadioButton?.buttonRenderer?.navigationEndpoint?.watchEndpoint
    const sections: any[] = j.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? []
    const songs = sections.find((s) => s.musicShelfRenderer)?.musicShelfRenderer
    const topSongs = (songs?.contents ?? [])
      .map((c: any) => parseListItem(c.musicResponsiveListItemRenderer, { artist: name, artistId: id }))
      .filter(notNull)
    const morePlaylist = songs?.bottomEndpoint?.browseEndpoint?.browseId ?? browseId(runs(songs?.title)[0])
    return {
      id,
      name,
      subtitle: text(head?.subscriptionButton?.subscribeButtonRenderer?.subscriberCountText),
      thumbnail,
      radio: watch?.videoId && watch?.playlistId ? { videoId: watch.videoId, playlistId: watch.playlistId } : null,
      topSongs,
      topSongsPlaylist: morePlaylist?.startsWith('VL') ? morePlaylist : undefined,
      shelves: sections.map((s) => parseShelf(s.musicCarouselShelfRenderer)).filter(notNull),
    }
  })
}
