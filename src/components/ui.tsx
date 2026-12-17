import React, { useEffect, useRef, useState } from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { AudioLines, CircleArrowDown, CircleCheck } from 'lucide-react'
import { contextMenuAtom, navigateAtom, downloadsAtom, settingsAtom, showToastAtom, type MenuTarget } from '../store/player'
import { useT } from '../i18n'
import type { Track } from '../types'

export function formatTime(s: number) {
  if (!s || !Number.isFinite(s)) return '0:00'
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = Math.floor(s % 60).toString().padStart(2, '0')
  return h ? `${h}:${m.toString().padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

// Ask Google's image CDN for the size we display (2x for HiDPI) instead of decoding 544px everywhere.
export function sized(src: string | undefined, px: number) {
  return src?.replace(/=w\d+-h\d+/, `=w${px}-h${px}`)
}

// YouTube Music's editorial covers carry its round logo in the top-left corner (centre ~5.9 % in, radius ~3.7 %).
// Repaint it with the background colour around it and put the ZS mark there: once per cover, kept as a blob URL.
const zsCovers = new Map<string, Promise<string | null>>()
const Z_PATH = 'M 318 318 H 706 L 318 706 H 706'
export function zsCover(url: string): Promise<string | null> {
  let hit = zsCovers.get(url)
  if (!hit) {
    hit = (async () => {
      const data = await window.zsound.coverData(url)
      if (!data) return null
      const img = new Image()
      img.src = data
      await img.decode()
      const W = img.naturalWidth
      const c = document.createElement('canvas')
      c.width = W
      c.height = img.naturalHeight
      const g = c.getContext('2d', { willReadFrequently: true })!
      g.drawImage(img, 0, 0)
      const cx = W * 0.059, cy = W * 0.059
      // Background: median of a ring of pixels just outside the logo.
      const ch: number[][] = [[], [], []]
      for (let a = 0; a < 32; a++) {
        const x = Math.round(cx + Math.cos((a / 32) * 2 * Math.PI) * W * 0.07)
        const y = Math.round(cy + Math.sin((a / 32) * 2 * Math.PI) * W * 0.07)
        if (x < 1 || y < 1) continue
        const p = g.getImageData(x, y, 1, 1).data
        for (let k = 0; k < 3; k++) ch[k].push(p[k])
      }
      const mid = ch.map((v) => v.sort((p, q) => p - q)[v.length >> 1] ?? 128)
      g.fillStyle = `rgb(${mid.join(',')})`
      g.beginPath()
      g.arc(cx, cy, W * 0.05, 0, 2 * Math.PI)
      g.fill()
      // ZS mark: night tile with the glowing Z, the size of the old logo.
      const s = W * 0.07
      const tile = g.createLinearGradient(cx - s / 2, cy - s / 2, cx + s / 2, cy + s / 2)
      tile.addColorStop(0, '#121a44')
      tile.addColorStop(1, '#05081a')
      g.fillStyle = tile
      g.beginPath()
      g.roundRect(cx - s / 2, cy - s / 2, s, s, s * 0.28)
      g.fill()
      g.save()
      g.translate(cx, cy)
      g.scale((s * 0.6) / 504, (s * 0.6) / 504)
      g.translate(-512, -512)
      g.strokeStyle = '#9cc4ff'
      g.lineWidth = 116
      g.lineCap = 'round'
      g.lineJoin = 'round'
      g.shadowColor = 'rgba(106,166,255,0.9)'
      g.shadowBlur = 60
      g.stroke(new Path2D(Z_PATH))
      g.restore()
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92))
      return blob ? URL.createObjectURL(blob) : null
    })().catch(() => null)
    zsCovers.set(url, hit)
    if (zsCovers.size > 120) {
      const oldest = zsCovers.keys().next().value
      if (oldest !== undefined) {
        const evicted = zsCovers.get(oldest)
        zsCovers.delete(oldest)
        void evicted?.then((blobUrl) => { if (blobUrl?.startsWith('blob:')) URL.revokeObjectURL(blobUrl) })
      }
    }
  }
  return hit
}

// Covers that do not exist (a file on this PC with no picture inside): asked once per session, not on every render.
const missingCovers = new Set<string>()

export function Cover({ src, size = 96, className = '', rounded = 'rounded-lg', yt = false }: { src?: string; size?: number; className?: string; rounded?: string; yt?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null)
  const [clean, setClean] = useState<{ from: string; to: string } | null>(null)
  const url = sized(src, size)
  useEffect(() => {
    if (!yt || !url) return
    let live = true
    void zsCover(url).then((to) => { if (live) setClean({ from: url, to: to ?? url }) })
    return () => { live = false }
  }, [yt, url])
  if (yt && url && clean?.from !== url) return <div className={`${className} ${rounded} flex-shrink-0 bg-zs-surface`} />
  const shown = yt && clean ? clean.to : url
  if (!url || failed === url || missingCovers.has(url)) {
    return (
      <div className={`${className} ${rounded} flex items-center justify-center flex-shrink-0`} style={{ background: 'linear-gradient(135deg, rgb(var(--accent) / 0.35), rgb(var(--surface)))' }}>
        <AudioLines className="w-1/3 h-1/3 text-white/40" />
      </div>
    )
  }
  return <img src={shown} alt="" draggable={false} loading="lazy" decoding="async" onError={() => { missingCovers.add(url); setFailed(url) }} className={`${className} ${rounded} object-cover flex-shrink-0 bg-zs-surface`} />
}

/** A picked image as a centred square JPEG data URL (playlist and file covers). null when it is not an image. */
export async function squareJpeg(file: File, px = 512): Promise<string | null> {
  const bmp = await createImageBitmap(file).catch(() => null)
  if (!bmp) return null
  const side = Math.min(bmp.width, bmp.height)
  const c = document.createElement('canvas')
  c.width = c.height = px
  c.getContext('2d')!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, px, px)
  bmp.close()
  return c.toDataURL('image/jpeg', 0.86)
}

/** "FLAC · 24-bit · 96 kHz": what a file on this PC really is. Hi-Res = 24-bit and more than 48 kHz (studio master). */
export function fileSpec(m: { codec: string; bits?: number; sampleRate: number; kbps: number; lossless?: boolean }) {
  const rate = m.sampleRate ? `${+(m.sampleRate / 1000).toFixed(1)} kHz` : ''
  return [m.codec, m.lossless ? (m.bits ? `${m.bits}-bit` : '') : m.kbps ? `${m.kbps} kbps` : '', rate].filter(Boolean).join(' · ')
}
export const isHiRes = (m: { lossless?: boolean; bits?: number; sampleRate: number }) => !!m.lossless && (m.bits ?? 0) >= 24 && m.sampleRate > 48000

/** Small tag next to a title: this song is a lossless file on this PC. */
export function LosslessTag() {
  const t = useT()
  return <span className="ml-2 inline-flex items-center align-middle h-4 px-1.5 rounded-[5px] text-[9.5px] font-semibold tracking-wide text-zs-text/70 ring-1 ring-inset ring-white/20">{t('q.lossless').toUpperCase()}</span>
}

export function IconBtn({ onClick, title, active, disabled, className = '', children }: {
  onClick?: (e: React.MouseEvent) => void
  title: string
  active?: boolean
  disabled?: boolean
  className?: string
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={`flex items-center justify-center rounded-full transition-colors disabled:opacity-30 disabled:pointer-events-none ${
        active ? 'text-zs-accent-light' : 'text-zs-muted hover:text-zs-text'
      } ${className}`}
    >
      {children}
    </button>
  )
}

export function useOpenMenu() {
  const set = useSetAtom(contextMenuAtom)
  return (e: React.MouseEvent, track: Track, extra: Omit<MenuTarget, 'track'> = {}) => {
    e.preventDefault()
    e.stopPropagation()
    set({ x: e.clientX, y: e.clientY, track, ...extra })
  }
}

// Songs on screen are got ready once the view rests for 400 ms, so a click starts at once (hover still goes first).
const onScreen = new Map<Element, string>()
let restTimer: ReturnType<typeof setTimeout> | undefined
const screenWatch = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const id = (e.target as HTMLElement).dataset.track
    if (e.isIntersecting && id) onScreen.set(e.target, id)
    else onScreen.delete(e.target)
  }
  clearTimeout(restTimer)
  restTimer = setTimeout(() => {
    const top = [...onScreen].map(([el, id]) => ({ id, y: el.getBoundingClientRect().top })).sort((a, b) => a.y - b.y)
    if (top.length) window.zsound.warmVisible(top.slice(0, 10).map((x) => x.id))
  }, 400)
})
/** Put on a song's element, with data-track={id}. */
export function useOnScreen(id: string) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    screenWatch.observe(el)
    return () => { screenWatch.unobserve(el); onScreen.delete(el) }
  }, [id])
  return ref
}

/** Downloads a whole list for offline listening; shows a check once everything is saved. */
export function DownloadAll({ tracks, className = 'w-10 h-10', icon = 'w-6 h-6' }: { tracks: Track[]; className?: string; icon?: string }) {
  const downloads = useAtomValue(downloadsAtom)
  const quality = useAtomValue(settingsAtom).quality
  const toast = useSetAtom(showToastAtom)
  const t = useT()
  if (!tracks.length) return null
  const missing = tracks.filter((tr) => downloads[tr.id]?.status !== 'done')
  const done = missing.length === 0
  return (
    <IconBtn
      title={t(done ? 'dl.done' : 'dl.all')}
      active={done}
      onClick={() => {
        if (done) return
        window.zsound.download(missing, quality)
        toast(t('dl.queued', { n: missing.length }))
      }}
      className={className}
    >
      {done ? <CircleCheck className={icon} /> : <CircleArrowDown className={icon} />}
    </IconBtn>
  )
}

/** Artist name that opens the artist page when we know their id. */
/** Artist names, each opening its own page ("BOJAN, AVIE": AVIE opens AVIE). A name without a known id (tracks saved
 *  before 0.0.8) is found with an artist search on click. */
export function ArtistLink({ track, className = 'text-xs text-zs-muted truncate' }: { track: Track; className?: string }) {
  const navigate = useSetAtom(navigateAtom)
  const names = track.artist.split(', ')
  const ids = track.artistIds?.length === names.length ? track.artistIds : names.map((_, i) => (i === 0 ? track.artistId ?? '' : ''))
  const open = async (e: React.SyntheticEvent, i: number) => {
    e.stopPropagation()
    let id = ids[i]
    if (!id) {
      const hits = await window.zsound.searchKind(names[i], 'artists').catch(() => [])
      id = (hits.find((h) => h.title.toLowerCase() === names[i].toLowerCase()) ?? hits[0])?.id ?? ''
    }
    if (id) navigate({ kind: 'artist', id })
  }
  return (
    <div className={className}>
      {names.map((name, i) => (
        <React.Fragment key={i}>
          {i > 0 && ', '}
          <span role="link" tabIndex={0} onClick={(e) => open(e, i)} onKeyDown={(e) => { if (e.key === 'Enter') void open(e, i) }} className="cursor-pointer hover:text-zs-text hover:underline underline-offset-2">
            {name}
          </span>
        </React.Fragment>
      ))}
    </div>
  )
}

// --- drag & drop: rows carry the track (drop on a playlist / Liked) and their list + index (reorder in place) ---
export const DRAG_TRACK = 'application/x-zs-track'
let dragging: { group: string; index: number } | null = null

export function dragProps(track: Track, group: string, index: number) {
  return {
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      dragging = { group, index }
      e.dataTransfer.setData(DRAG_TRACK, JSON.stringify(track))
      e.dataTransfer.effectAllowed = 'copyMove'
    },
    onDragEnd: () => { dragging = null },
  }
}

/** Reorder rows of one list; `over` is the row a drop would land on (for the indicator). */
export function useReorder(group: string, onMove?: (from: number, to: number) => void) {
  const [over, setOver] = useState<number | null>(null)
  const props = (index: number) => onMove ? {
    onDragOver: (e: React.DragEvent) => {
      if (dragging?.group !== group) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setOver(index)
    },
    onDragLeave: () => setOver((o) => (o === index ? null : o)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setOver(null)
      if (dragging?.group === group && dragging.index !== index) onMove(dragging.index, index)
    },
  } : {}
  return { over, props }
}

/** A target that accepts a dragged track (sidebar playlists, Liked songs). */
export function trackDrop(onTrack: (track: Track) => void, setOver?: (on: boolean) => void) {
  return {
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TRACK)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      setOver?.(true)
    },
    onDragLeave: () => setOver?.(false),
    onDrop: (e: React.DragEvent) => {
      setOver?.(false)
      const raw = e.dataTransfer.getData(DRAG_TRACK)
      if (!raw) return
      e.preventDefault()
      try { onTrack(JSON.parse(raw)) } catch { /* not ours */ }
    },
  }
}

// YouTube Music's own playlists (their covers carry its logo: Cover yt swaps it for the ZS mark).
export const isYtEditorial = (id: string) => /^(VL)?RDCLAK/.test(id)
export const cleanSubtitle = (s: string) => s.replace(/^YouTube Music\s*•\s*/, '')

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton rounded-xl ${className}`} />
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className="relative w-10 h-6 rounded-full transition-colors flex-shrink-0 border border-white/10"
      style={{ background: on ? 'var(--zs-accent)' : 'rgba(255,255,255,0.1)' }}
    >
      <span className="absolute top-[3px] w-4 h-4 rounded-full bg-[#eef2fb] transition-all" style={{ left: on ? 19 : 3 }} />
    </button>
  )
}
