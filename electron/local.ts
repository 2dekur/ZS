// Music on this PC: folders of audio files, read with their tags, played through the same engine as everything else.
// Each file gets an 11-character id (like a YouTube one), so the queue, buffers, EQ and lyrics all just work.
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { Readable } from 'stream'
import { parseRange } from './zsbuffer'
import type { Track } from './ytmusic'

const MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav',
}
const MAX_FILES = 20_000

interface LocalTrack extends Track { path: string; mtime: number; codec: string; kbps: number; sampleRate: number; lossless: boolean; bits?: number }
/** What the user changed in Zsound (the audio files themselves are never written). `cover`: version of a picked cover. */
export interface LocalEdit { title?: string; artist?: string; album?: string; cover?: number }
interface Index { folders: string[]; tracks: Record<string, LocalTrack>; edits?: Record<string, LocalEdit> }

let file = ''
let coverDir = ''
let index: Index = { folders: [], tracks: {} }
const covers = new Map<string, { mime: string; data: Uint8Array } | null>()

export const idOf = (p: string) => `L${crypto.createHash('sha1').update(p.toLowerCase()).digest('base64url').slice(0, 10)}`

export function initLocal(userData: string) {
  file = path.join(userData, 'local.json')
  coverDir = path.join(userData, 'local-covers')
  try { index = { folders: [], tracks: {}, ...JSON.parse(fs.readFileSync(file, 'utf8')) } } catch { /* first run */ }
}

const save = () => {
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(index))
  fs.renameSync(tmp, file)
}
// hasOwn, not `in`: "constructor" is a valid 11-character id and would match the prototype.
export const has = (id: string) => typeof id === 'string' && Object.hasOwn(index.tracks, id)
export const folders = () => index.folders
const strip = ({ path: _p, mtime: _m, codec: _c, kbps: _k, sampleRate: _s, lossless, bits: _b, ...t }: LocalTrack): Track => (lossless ? { ...t, lossless } : t)
function shown(t: LocalTrack): Track {
  const e = index.edits?.[t.id]
  if (!e) return strip(t)
  return {
    ...strip(t),
    ...(e.title && { title: e.title }),
    ...(e.artist && { artist: e.artist }),
    ...(e.album && { album: e.album }),
    ...(e.cover && { thumbnail: `zsa://cover/${t.id}?v=${e.cover}` }),
  }
}
export const list = (): Track[] => Object.values(index.tracks).map(shown).sort((a, b) => a.artist.localeCompare(b.artist) || a.album.localeCompare(b.album) || a.title.localeCompare(b.title))

const field = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 200) : undefined)
/** Changes a file's title, artist, album or cover inside Zsound. '' gives the file's own tag back; cover null removes
 *  the picked one. The cover comes as a JPEG/PNG data URL (resized by the app), at most 2 MB. */
export function editTrack(id: string, patch: { title?: unknown; artist?: unknown; album?: unknown; cover?: unknown }): Track[] {
  if (!has(id)) return list()
  const e: LocalEdit = { ...index.edits?.[id] }
  for (const k of ['title', 'artist', 'album'] as const) {
    const v = field(patch[k])
    if (v === undefined) continue
    if (v) e[k] = v
    else delete e[k]
  }
  const pic = path.join(coverDir, `${id}.jpg`)
  if (patch.cover === null) {
    fs.rmSync(pic, { force: true })
    delete e.cover
  } else if (typeof patch.cover === 'string') {
    const m = patch.cover.match(/^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/)
    if (m && m[2].length < 2_800_000) {
      fs.mkdirSync(coverDir, { recursive: true })
      fs.writeFileSync(pic, Buffer.from(m[2], 'base64'))
      e.cover = Date.now()
    }
  }
  covers.delete(id)
  index.edits = { ...index.edits, [id]: e }
  if (!Object.keys(e).length) delete index.edits[id]
  save()
  return list()
}

function walk(dir: string, out: string[]) {
  let entries: fs.Dirent[]
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of entries) {
    if (out.length >= MAX_FILES) return
    const p = path.join(dir, e.name)
    if (e.isDirectory() && !e.name.startsWith('.')) walk(p, out)
    else if (e.isFile() && MIME[path.extname(e.name).toLowerCase()]) out.push(p)
  }
}

/** "Artist - Title.mp3" when the file has no tags. */
export function fromFileName(p: string): { title: string; artist: string } {
  const base = path.basename(p, path.extname(p)).replace(/^\d{1,3}[\s.\-_]+/, '')
  const m = base.match(/^(.+?)\s+-\s+(.+)$/)
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: '', title: base.trim() }
}

/** Reads every folder: only new or changed files are parsed again. Removed files leave the index. */
export async function scan(): Promise<Track[]> {
  const { parseFile } = await import('music-metadata')
  const files: string[] = []
  for (const f of index.folders) walk(f, files)
  const next: Record<string, LocalTrack> = {}
  for (const p of files) {
    const id = idOf(p)
    let mtime = 0
    try { mtime = fs.statSync(p).mtimeMs } catch { continue }
    const known = index.tracks[id]
    // `bits` arrived in 0.0.11: files indexed before are read once more to get it.
    if (known && known.mtime === mtime && known.bits !== undefined) { next[id] = known; continue }
    try {
      const m = await parseFile(p, { duration: true, skipCovers: true })
      const guess = fromFileName(p)
      next[id] = {
        id, path: p, mtime,
        title: m.common.title?.trim() || guess.title,
        artist: (m.common.artists?.join(', ') || m.common.artist || guess.artist || 'Unknown').trim(),
        album: m.common.album?.trim() || path.basename(path.dirname(p)),
        duration: Math.round(m.format.duration ?? 0),
        thumbnail: `zsa://cover/${id}`,
        codec: m.format.codec ?? path.extname(p).slice(1).toUpperCase(),
        kbps: Math.round((m.format.bitrate ?? 0) / 1000),
        sampleRate: m.format.sampleRate ?? 0,
        lossless: m.format.lossless === true,
        bits: m.format.bitsPerSample ?? 0,
      }
    } catch { /* unreadable file: skipped */ }
  }
  index.tracks = next
  save()
  return list()
}

export async function addFolder(dir: string) {
  if (!index.folders.includes(dir)) index.folders.push(dir)
  return scan()
}

export async function removeFolder(dir: string) {
  index.folders = index.folders.filter((f) => f !== dir)
  return scan()
}

/** Plays straight from disk, seekable (Range). */
export function serve(id: string, rangeHeader: string | null): Response {
  const t = index.tracks[id]
  if (!t) return new Response('file not found', { status: 404 })
  let size = 0
  try { size = fs.statSync(t.path).size } catch { return new Response('file not found', { status: 404 }) }
  const [start, end] = parseRange(rangeHeader, size)
  if (!size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  const body = Readable.toWeb(fs.createReadStream(t.path, { start, end })) as ReadableStream
  return new Response(body, {
    status: 206,
    headers: {
      'Content-Type': MIME[path.extname(t.path).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': String(end - start + 1),
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    },
  })
}

/** The cover embedded in the file (read once, kept in memory). */
export async function cover(id: string): Promise<Response> {
  const t = index.tracks[id]
  if (!t) return new Response(null, { status: 404 })
  if (!covers.has(id) && index.edits?.[id]?.cover) {
    const data = await fs.promises.readFile(path.join(coverDir, `${id}.jpg`)).catch(() => null)
    if (data) covers.set(id, { mime: data[0] === 0x89 ? 'image/png' : 'image/jpeg', data })
  }
  if (!covers.has(id)) {
    const { parseFile } = await import('music-metadata')
    const pic = await parseFile(t.path, { duration: false }).then((m) => m.common.picture?.[0]).catch(() => undefined)
    covers.set(id, pic ? { mime: pic.format, data: pic.data } : null)
    if (covers.size > 300) covers.delete(covers.keys().next().value!)
  }
  const c = covers.get(id)
  return c ? new Response(c.data, { headers: { 'Content-Type': c.mime, 'Cache-Control': 'max-age=86400', 'Access-Control-Allow-Origin': '*' } }) : new Response(null, { status: 404 })
}

export function meta(id: string) {
  const t = index.tracks[id]
  return { quality: t.lossless ? 'zs' : 'high', codec: t.codec, kbps: t.kbps, sampleRate: t.sampleRate, loudnessDb: null, engine: 'local', itag: 0, lossless: t.lossless, bits: t.bits ?? 0 }
}
