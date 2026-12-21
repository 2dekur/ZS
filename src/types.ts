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

export interface Playlist {
  id: string
  name: string
  tracks: Track[]
  createdAt: number
  /** Your own cover (JPEG data URL, 512 px). */
  cover?: string
  description?: string
  /** Folder shown in the sidebar. */
  folder?: string
}

/** words: timing of each word (ZS AI), for exact karaoke. */
export interface LyricLine { time: number; text: string; words?: { t: number; w: string }[] }
export type LyricsSource = 'lrclib' | 'youtube' | 'genius' | 'zsai'
/** lang: language of the lyrics (plain ones) or the one ZS AI used. ai: how ZS AI made the synced lines. */
export interface LyricsResult { synced: LyricLine[] | null; plain: string | null; source: LyricsSource | null; lang?: string | null; ai?: 'aligned' | 'written' }

/** 'auto': picked per song from the connection speed (resolved by the main process, never the tier of a stream). */
export type Quality = 'auto' | 'low' | 'normal' | 'high' | 'zs'
export type RepeatMode = 'off' | 'all' | 'one'
export type AlgoMode = 'style' | 'balanced' | 'discover'

export interface StreamMeta {
  quality: Quality
  codec: string
  kbps: number
  sampleRate: number
  loudnessDb: number | null
  engine: 'zs' | 'fallback' | 'local'
  itag: number
  /** Files on this PC: lossless format and its bit depth (16, 24…). */
  lossless?: boolean
  bits?: number
}

export type UpdateState =
  | { status: 'idle' | 'checking' | 'latest' }
  | { status: 'available'; version: string; notes: string }
  | { status: 'downloading'; percent: number }
  | { status: 'ready'; version: string }
  | { status: 'error'; message: string }

export type Theme = 'glass' | 'oled' | 'basic'

export interface Settings {
  quality: Quality
  /** Not set: Liquid Glass. */
  theme?: Theme
  normalize: boolean
  eqEnabled: boolean
  eq: number[]
  autoplay: boolean
  zsLoudness?: boolean
  algoMode?: AlgoMode
  crossfade?: number
  closeToTray?: boolean
  dynamicColor?: boolean
  /** Christmas theme. Not set: on by itself from December 1 to January 1. */
  xmas?: boolean
  discord?: boolean
  speed?: number
  globalKeys?: boolean
  /** ZS Lyrics translation language ('' = off). */
  lyricsLang?: string
  /** ZS Sound: correction for the user's headphones (AutoEQ), null = none. */
  headphone?: HeadphoneEq | null
  /** Phone remote on the local network. */
  remote?: boolean
  /** Auto-download liked songs and today's ZS Mixes. */
  autoDownload?: boolean
  /** ZS AI writes lyrics on its own for songs that have none (else: a button). Default on. */
  /** ZS AI on this PC (syncing and writing lyrics). Off: nothing runs, nothing loaded; saved results still show. */
  zsAi?: boolean
  zsAiAuto?: boolean
  /** ZS Spatial: headphone crossfeed (sound in front of you, less fatigue). */
  spatial?: boolean
  /** Lyrics text size (1 = normal). */
  lyricsScale?: number
  /** Full screen shows the lyrics alone, without the big cover. */
  lyricsOnly?: boolean
  /** Largest picture for music videos (1080, 720…); 0 or missing = Auto, from the connection speed. */
  videoQuality?: number
  /** Shows the karaoke button (lyrics and full screen). Off by default. */
  karaoke?: boolean
  /** Smart shuffle: shuffle also slips in recommendations (one every 4 songs). */
  smartShuffle?: boolean
  /** Windows notification with the cover on each new song, when Zsound is in the background. Off by default. */
  trackToast?: boolean
  /** Keyboard shortcuts changed by the user (keys.ts actions -> "Ctrl+ArrowRight"; '' = none). */
  shortcuts?: Partial<Record<import('./audio/keys').Action, string>>
}

export interface HeadphoneEq { name: string; source: string; preamp: number; filters: { type: 'LSC' | 'PK' | 'HSC'; fc: number; gain: number; q: number }[] }

export interface SearchAll { top: Collection | null; artists: Collection[]; albums: Collection[]; playlists: Collection[] }
export type SearchKind = 'artists' | 'albums' | 'playlists'
export interface Mood { title: string; params: string; color: string }
export interface FollowedArtist { id: string; name: string; thumbnail: string }

export interface DownloadState { status: 'queued' | 'downloading' | 'done' | 'error' | 'removed'; progress?: number }
export type SmartId = 'moment' | 'repeat' | 'forgotten' | 'weekly'

export interface NowPlaying { id?: string; title: string; artist: string; thumbnail: string; playing: boolean; duration: number; position: number }
export type RemoteCommand = 'toggle' | 'next' | 'previous' | 'volup' | 'voldown'

export type View =
  | { kind: 'home' }
  | { kind: 'search' }
  | { kind: 'library' }
  | { kind: 'liked' }
  | { kind: 'settings' }
  | { kind: 'playlist'; id: string }
  | { kind: 'collection'; id: string }
  | { kind: 'artist'; id: string }
  | { kind: 'stats' }
  | { kind: 'downloads' }
  | { kind: 'smart'; id: SmartId }
  | { kind: 'zsmix'; n: number }
  | { kind: 'releases' }
  | { kind: 'history' }
  | { kind: 'mood'; params: string; title: string }
  | { kind: 'local' }

declare global {
  interface Window {
    zsound: {
      search: (q: string) => Promise<Track[]>
      suggestions: (q: string) => Promise<string[]>
      radio: (id: string, playlistId?: string) => Promise<Track[]>
      getLyrics: (id: string, t: { title: string; artist: string; duration: number }) => Promise<LyricsResult>
      saveAiLyrics: (id: string, lines: LyricLine[], meta: { lang: string | null; mode: 'aligned' | 'written' }) => Promise<boolean>
      translateLyrics: (lines: string[], to: string) => Promise<string[] | null>
      searchHeadphones: (q: string) => Promise<{ name: string; path: string; source: string }[]>
      localList: () => Promise<Track[]>
      localFolders: () => Promise<string[]>
      localAdd: () => Promise<Track[] | null>
      localRemove: (dir: string) => Promise<Track[]>
      localRescan: () => Promise<Track[]>
      /** Listen together: starts (link for the friends) or stops the sharing server. */
      setTogether: (on: boolean) => Promise<string | null>
      togetherInfo: () => Promise<{ url: string | null; listeners: number }>
      /** Title/artist/album ('' = the file's own tag) and cover (JPEG data URL, null = remove), inside Zsound only. */
      localEdit: (id: string, patch: { title?: string; artist?: string; album?: string; cover?: string | null }) => Promise<Track[]>
      onLocalChanged: (cb: () => void) => () => void
      headphoneProfile: (path: string) => Promise<HeadphoneEq | null>
      home: () => Promise<Shelf[]>
      searchAll: (q: string) => Promise<SearchAll>
      moods: () => Promise<{ title: string; items: Mood[] }[]>
      /** The picture of a mood or genre tile (its first playlist's cover). */
      moodCover: (params: string) => Promise<string | null>
      mood: (params: string) => Promise<Shelf[]>
      searchKind: (q: string, kind: SearchKind) => Promise<Collection[]>
      toggleFullscreen: (on?: boolean) => void
      showWindow: () => void
      saveBackup: (json: string) => Promise<boolean>
      openBackup: () => Promise<string | null>
      collection: (id: string, full?: boolean) => Promise<CollectionPage>
      artist: (id: string) => Promise<ArtistPage>
      importLink: (url: string) => Promise<{ name: string; tracks: Track[]; missed: number }>
      onImportProgress: (cb: (p: { done: number; total: number }) => void) => () => void
      coverColor: (url: string) => Promise<[number, number, number] | null>
      prefetch: (id: string) => void
      /** Songs on screen now, top first: main gets their first seconds ready. */
      warmVisible: (ids: string[]) => void
      /** Christmas icon for the window, the taskbar and the tray. */
      setXmas: (on: boolean) => void
      preload: (id: string) => void
      bufferStats: () => Promise<{ tracks: number; mb: number }>
      streamInfo: (id: string, q: Quality) => Promise<StreamMeta | null>
      storeGet: (key: string) => string | null
      storeSet: (key: string, value: string | null) => void
      nowPlaying: (np: NowPlaying | null) => void
      onNowPlaying: (cb: (np: NowPlaying | null) => void) => () => void
      sendCommand: (cmd: RemoteCommand) => void
      onCommand: (cb: (cmd: RemoteCommand) => void) => () => void
      toggleMini: () => void
      thumbarIcons: (icons: Record<'previous' | 'play' | 'pause' | 'next', string>) => void
      setRemote: (on: boolean) => Promise<string | null>
      setGlobalKeys: (on: boolean) => void
      startup: (on?: boolean) => Promise<boolean>
      copyImage: (dataUrl: string) => Promise<boolean>
      coverData: (url: string) => Promise<string | null>
      /** Can the internet be reached right now (3 s test). */
      online: () => Promise<boolean>
      /** A song's current details from YouTube Music (all artists), to refresh saved copies. */
      trackInfo: (id: string) => Promise<Track | null>
      songOf: (id: string) => Promise<Track | null>
      clipOf: (id: string, known?: string) => Promise<string | null>
      /** Release smoke test only (ZSOUND_SMOKE=1): makes the engine's network fail. Rejects in a normal run. */
      onRefused: (cb: (id: string) => void) => void
      testOffline: (on: boolean) => Promise<void>
      testRefuse: (what: boolean | 'all') => Promise<void>
      download: (tracks: Track[], q: Quality) => void
      removeDownload: (id: string) => void
      downloads: () => Promise<{ track: Track; size: number; savedAt: number }[]>
      onDownloadState: (cb: (s: DownloadState & { id: string }) => void) => () => void
      discordAvailable: () => Promise<boolean>
      appInfo: () => Promise<{ version: string; packaged: boolean; hardwareAcceleration: boolean; hardwareAccelerationPref: boolean }>
      setHardwareAcceleration: (on: boolean) => Promise<boolean>
      relaunch: () => void
      setLang: (lang: string) => void
      checkUpdate: () => Promise<boolean>
      downloadUpdate: () => Promise<boolean>
      installUpdate: () => void
      onUpdate: (cb: (state: UpdateState) => void) => () => void
      minimize: () => void
      maximize: () => void
      close: () => void
    }
  }
}
