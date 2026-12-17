// Offline downloads: whole tracks saved encrypted in userData/offline, served from disk with no network.
import { net, safeStorage } from 'electron'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { seal, open } from './vault'
import { refreshVisitor } from './ytmusic'
import { resolve } from './zsengine'
import { pick, describe, type Quality, type StreamMeta } from './zsquality'
import { parseRange } from './zsbuffer'
import type { Track } from './ytmusic'

interface Entry { track: Track; size: number; mime: string; meta: StreamMeta; savedAt: number }
export interface OfflineState { id: string; status: 'queued' | 'downloading' | 'done' | 'error' | 'removed'; progress?: number }

let dir = ''
let index: Record<string, Entry> = {}
let key: Buffer
let notify: (s: OfflineState) => void = () => {}
const queue: { track: Track; quality: Quality }[] = []
const busy = new Set<string>()
let cache: { id: string; data: Buffer } | null = null

const fileOf = (id: string) => path.join(dir, `${id}.zs`)
const indexFile = () => path.join(dir, 'index.json')

function saveIndex() {
  fs.writeFileSync(`${indexFile()}.tmp`, JSON.stringify(index))
  fs.renameSync(`${indexFile()}.tmp`, indexFile())
}

// The key never sits on disk in the clear: Windows DPAPI (safeStorage) protects it.
function loadKey(): Buffer {
  const keyFile = path.join(dir, 'key.bin')
  const protect = safeStorage.isEncryptionAvailable()
  if (fs.existsSync(keyFile)) {
    const raw = fs.readFileSync(keyFile)
    return Buffer.from(protect ? safeStorage.decryptString(raw) : raw.toString(), 'base64')
  }
  const fresh = crypto.randomBytes(32)
  fs.writeFileSync(keyFile, protect ? safeStorage.encryptString(fresh.toString('base64')) : fresh.toString('base64'))
  return fresh
}

export function initOffline(userData: string, onState: (s: OfflineState) => void) {
  dir = path.join(userData, 'offline')
  fs.mkdirSync(dir, { recursive: true })
  try { index = JSON.parse(fs.readFileSync(indexFile(), 'utf8')) } catch { index = {} }
  key = loadKey()
  notify = onState
}

export const has = (id: string) => id in index && fs.existsSync(fileOf(id))
export const meta = (id: string): StreamMeta | null => index[id]?.meta ?? null
export const list = () =>
  Object.values(index).sort((a, b) => b.savedAt - a.savedAt).map((e) => ({ track: e.track, size: e.size, savedAt: e.savedAt }))

export function enqueue(tracks: Track[], quality: Quality) {
  for (const track of tracks) {
    if (has(track.id) || busy.has(track.id) || queue.some((q) => q.track.id === track.id)) continue
    queue.push({ track, quality })
    notify({ id: track.id, status: 'queued' })
  }
  pump()
}

function pump() {
  while (busy.size < 2 && queue.length) {
    const job = queue.shift()!
    busy.add(job.track.id)
    void download(job).finally(() => {
      busy.delete(job.track.id)
      pump()
    })
  }
}

async function download({ track, quality }: { track: Track; quality: Quality }) {
  const id = track.id
  try {
    notify({ id, status: 'downloading', progress: 0 })
    const ask = async (force: boolean, excludeUa?: string) => {
      const r = await resolve(id, { force })
      const pool = excludeUa ? { ...r!, formats: r?.formats.filter((x) => x.headers['User-Agent'] !== excludeUa) ?? [] } : r
      const f = pool && pool.formats.length ? pick(pool, quality) : null
      if (!r || !f?.size) throw new Error('no stream')
      return {
        r,
        f,
        res: await net.fetch(f.url, {
          headers: { ...f.headers, Range: `bytes=0-${f.size - 1}` },
          signal: AbortSignal.timeout(60_000),
        }),
      }
    }
    let { r, f, res } = await ask(false)
    if (res.status === 403 || res.status === 410) { // refused to this YouTube session: try refreshed session, then alternate client
      await refreshVisitor().catch(() => null)
      ;({ r, f, res } = await ask(true))
      if (res.status === 403 || res.status === 410) {
        const alt = await ask(true, f.headers['User-Agent']).catch(() => null)
        if (alt) ({ r, f, res } = alt)
      }
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const chunks: Buffer[] = []
    let got = 0
    let shown = 0
    const reader = res.body!.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(Buffer.from(value))
      got += value.byteLength
      const pct = Math.floor((got / f.size) * 10) * 10
      if (pct > shown) notify({ id, status: 'downloading', progress: (shown = pct) })
    }
    const data = Buffer.concat(chunks)
    if (data.length < f.size) throw new Error(`incomplete download (${data.length}/${f.size})`)
    fs.writeFileSync(`${fileOf(id)}.tmp`, seal(key, data))
    fs.renameSync(`${fileOf(id)}.tmp`, fileOf(id))
    index[id] = { track, size: data.length, mime: f.mime || 'audio/webm', meta: describe(r, f, quality), savedAt: Date.now() }
    saveIndex()
    notify({ id, status: 'done' })
  } catch (e) {
    console.error('[offline]', id, (e as Error).message)
    notify({ id, status: 'error' })
  }
}

export function remove(id: string) {
  delete index[id]
  fs.rmSync(fileOf(id), { force: true })
  if (cache?.id === id) cache = null
  saveIndex()
  notify({ id, status: 'removed' })
}

// Decrypts once per track (AES-CTR, a few ms for a song) and answers Range requests from memory.
export function serve(id: string, rangeHeader: string | null): Response {
  const entry = index[id]
  if (!entry) return new Response('not found', { status: 404 })
  if (cache?.id !== id) {
    try {
      cache = { id, data: open(key, fs.readFileSync(fileOf(id))) }
    } catch {
      return new Response('offline read error', { status: 500 })
    }
  }
  const data = cache.data
  const [start, end] = parseRange(rangeHeader, data.length)
  if (!data.length || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${data.length}` } })
  return new Response(new Uint8Array(data.subarray(start, end + 1)), {
    status: 206,
    headers: {
      'Content-Type': entry.mime,
      'Content-Length': String(end - start + 1),
      'Content-Range': `bytes ${start}-${end}/${data.length}`,
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    },
  })
}
