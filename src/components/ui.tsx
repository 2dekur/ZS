import React, { useState } from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { AudioLines, CircleArrowDown, CircleCheck } from 'lucide-react'
import { contextMenuAtom, navigateAtom, downloadsAtom, settingsAtom, showToastAtom } from '../store/player'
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

export function Cover({ src, size = 96, className = '', rounded = 'rounded-lg' }: { src?: string; size?: number; className?: string; rounded?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  const url = sized(src, size)
  if (!url || failed === url) {
    return (
      <div className={`${className} ${rounded} flex items-center justify-center flex-shrink-0`} style={{ background: 'linear-gradient(135deg, rgba(42,91,240,0.35), #0b1020)' }}>
        <AudioLines className="w-1/3 h-1/3 text-white/40" />
      </div>
    )
  }
  return <img src={url} alt="" draggable={false} loading="lazy" decoding="async" onError={() => setFailed(url)} className={`${className} ${rounded} object-cover flex-shrink-0 bg-zs-surface`} />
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
        active ? 'text-zs-accent-light' : 'text-zs-muted hover:text-zs-accent-light'
      } ${className}`}
    >
      {children}
    </button>
  )
}

export function useOpenMenu() {
  const set = useSetAtom(contextMenuAtom)
  return (e: React.MouseEvent, track: Track, extra: { playlistId?: string; index?: number } = {}) => {
    e.preventDefault()
    e.stopPropagation()
    set({ x: e.clientX, y: e.clientY, track, ...extra })
  }
}

/** Downloads a whole list for offline listening; shows a check once everything is saved. */
export function DownloadAll({ tracks }: { tracks: Track[] }) {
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
      className="w-10 h-10"
    >
      {done ? <CircleCheck className="w-6 h-6" /> : <CircleArrowDown className="w-6 h-6" />}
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
          <span role="link" tabIndex={0} onClick={(e) => open(e, i)} onKeyDown={(e) => { if (e.key === 'Enter') void open(e, i) }} className="cursor-pointer hover:text-zs-accent-light hover:underline">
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

// YouTube Music's own playlists carry its logo in the top-left corner: zoom from the bottom-right to crop it out.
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
