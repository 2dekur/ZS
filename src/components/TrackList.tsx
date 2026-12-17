import { memo, startTransition, useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAtomValue, useSetAtom } from 'jotai'
import { Heart, Ellipsis, Play, AudioLines, CircleArrowDown, Check, ListEnd, ListPlus, Trash, X } from 'lucide-react'
import {
  playContextAtom, currentTrackAtom, isPlayingAtom, likedIdsAtom, toggleLikeAtom, setLikedAtom, navigateAtom, downloadsAtom,
  addToQueueAtom, removeFromPlaylistAtom,
} from '../store/player'
import { Cover, IconBtn, DownloadAll, formatTime, useOpenMenu, useOnScreen, ArtistLink, dragProps, useReorder, LosslessTag } from './ui'
import { useT } from '../i18n'
import type { Track, DownloadState } from '../types'

interface Props {
  tracks: Track[]
  /** Shown in the queue as "Next from …" when a row is played in order. */
  contextName?: string
  /** Overrides playing the list in order (search plays a ZS mix instead). */
  onPlay?: (index: number) => void
  playlistId?: string
  showAlbum?: boolean
  /** Drag a row onto another row of the same list to move it (your playlists). */
  onReorder?: (from: number, to: number) => void
  /** Row -> position in the playlist, when the list shown is sorted or filtered ("remove from playlist" stays right). */
  indexOf?: (row: number) => number
}

interface Actions {
  click: (e: React.MouseEvent, i: number) => void
  menu: (e: React.MouseEvent, i: number) => void
  like: (track: Track) => void
  openAlbum: (id: string) => void
  drop: (i: number) => React.HTMLAttributes<HTMLDivElement>
}
interface RowProps {
  tr: Track
  i: number
  group: string
  showAlbum: boolean
  active: boolean
  playing: boolean
  liked: boolean
  selected: boolean
  over: boolean
  /** Can be reordered by drag & drop (a change must render the row again: its handlers differ). */
  movable: boolean
  download?: DownloadState
  /** Always the list's latest handlers, so a row only renders again when what it shows changes. */
  act: { current: Actions }
}

const Row = memo(function Row({ tr, i, group, showAlbum, active, playing, liked, selected, over, download, act }: RowProps) {
  const t = useT()
  const ref = useOnScreen(tr.id)
  const cols = showAlbum ? 'grid-cols-[2rem_minmax(0,5fr)_minmax(0,3fr)_2rem_3rem_2rem]' : 'grid-cols-[2rem_minmax(0,1fr)_2rem_3rem_2rem]'
  return (
    <div
      ref={ref}
      data-track={tr.id}
      {...dragProps(tr, group, i)}
      {...act.current.drop(i)}
      className={`track-row group grid ${cols} items-center gap-4 px-3.5 py-2 cursor-pointer ${active ? 'active' : ''} ${selected ? 'selected' : ''} ${over ? 'drop-line' : ''}`}
      onClick={(e) => act.current.click(e, i)}
      onMouseEnter={() => window.zsound.prefetch(tr.id)}
      onPointerDown={() => window.zsound.prefetch(tr.id)}
      onContextMenu={(e) => act.current.menu(e, i)}
    >
      <div className="text-xs text-zs-muted text-center tabular-nums">
        {selected
          ? <Check className="w-4 h-4 mx-auto text-zs-accent-light" strokeWidth={3} />
          : playing
            ? <AudioLines className="w-4 h-4 mx-auto text-zs-accent-light" />
            : <><span className="group-hover:hidden">{i + 1}</span><Play className="w-3.5 h-3.5 mx-auto hidden group-hover:block text-zs-text" fill="currentColor" /></>}
      </div>
      <div className="flex items-center gap-3 min-w-0">
        <Cover src={tr.thumbnail} size={96} className="w-11 h-11" rounded="rounded-xl" />
        <div className="min-w-0">
          <div className={`text-[14px] truncate ${active ? 'text-zs-accent-light font-medium' : 'text-zs-text hl'}`}>{tr.title}{tr.lossless && <LosslessTag />}</div>
          <ArtistLink track={tr} />
        </div>
      </div>
      {showAlbum && (
        <div className="text-xs text-zs-muted truncate">
          {tr.albumId
            ? <span className="hover:text-zs-accent-light hover:underline" onClick={(e) => { e.stopPropagation(); act.current.openAlbum(tr.albumId!) }}>{tr.album}</span>
            : tr.album}
        </div>
      )}
      <button
        type="button"
        title={t(liked ? 'menu.unlike' : 'menu.like')}
        aria-label={t(liked ? 'menu.unlike' : 'menu.like')}
        onClick={(e) => { e.stopPropagation(); act.current.like(tr) }}
        className={`justify-self-center transition-opacity ${liked ? 'text-zs-accent-light' : 'text-zs-muted hover:text-zs-accent-light opacity-0 group-hover:opacity-100'}`}
      >
        <Heart className="w-4 h-4" fill={liked ? 'currentColor' : 'none'} />
      </button>
      <div className="text-xs text-zs-muted tabular-nums text-right flex items-center justify-end gap-1.5">
        {download?.status === 'done' && <CircleArrowDown className="w-3.5 h-3.5 text-zs-accent-light" aria-label={t('dl.done')} />}
        {download?.status === 'downloading' && <span className="text-[10px] text-zs-accent-light">{download.progress ?? 0}%</span>}
        {tr.duration ? formatTime(tr.duration) : ''}
      </div>
      <button
        type="button"
        title={t('menu.more')}
        aria-label={t('menu.more')}
        onClick={(e) => act.current.menu(e, i)}
        className="justify-self-center text-zs-muted hover:text-zs-accent-light opacity-0 group-hover:opacity-100"
      >
        <Ellipsis className="w-4 h-4" />
      </button>
    </div>
  )
})

const NONE: ReadonlySet<number> = new Set()
const FIRST_ROWS = 40
/** Clears the selection of the list that has one: a page with several lists (History) selects in one at a time. */
let clearOther: (() => void) | null = null

export default function TrackList({ tracks, contextName = '', onPlay, playlistId, showAlbum = true, onReorder, indexOf }: Props) {
  const group = playlistId ? `pl:${playlistId}` : 'list'
  const { over, props: drop } = useReorder(group, onReorder)
  const playContext = useSetAtom(playContextAtom)
  const current = useAtomValue(currentTrackAtom)
  const isPlaying = useAtomValue(isPlayingAtom)
  const likedIds = useAtomValue(likedIdsAtom)
  const like = useSetAtom(toggleLikeAtom)
  const navigate = useSetAtom(navigateAtom)
  const openMenu = useOpenMenu()
  const downloads = useAtomValue(downloadsAtom)

  // A long list shows its first rows at once and fills in behind.
  const [all, setAll] = useState(false)
  useEffect(() => startTransition(() => setAll(true)), [])

  // Selection: Ctrl+click or Shift+click a row (or "Select several songs" in its menu), then plain clicks add to it.
  const [selected, setSelected] = useState(NONE)
  const anchor = useRef(0)
  const clear = useCallback(() => setSelected(NONE), [])
  const ids = tracks.map((tr) => tr.id).join()
  useEffect(clear, [clear, ids])
  const selecting = selected.size > 0
  useEffect(() => {
    if (!selecting) return
    clearOther?.()
    clearOther = clear
    return () => { if (clearOther === clear) clearOther = null }
  }, [selecting, clear])
  const start = (i: number) => { anchor.current = i; setSelected(new Set([i])) }
  const rows = [...selected].sort((a, b) => a - b).filter((i) => tracks[i])
  const many = { tracks: rows.map((i) => tracks[i]), indexes: rows.map((i) => indexOf?.(i) ?? i), done: clear }

  const act = useRef<Actions>(null!)
  act.current = {
    click: (e, i) => {
      if (e.shiftKey) {
        const from = selecting ? anchor.current : i
        anchor.current = from
        const range = Array.from({ length: Math.abs(i - from) + 1 }, (_, k) => Math.min(i, from) + k)
        setSelected(new Set([...selected, ...range]))
      } else if (e.ctrlKey || e.metaKey || selecting) {
        const next = new Set(selected)
        if (!next.delete(i)) next.add(i)
        anchor.current = i
        setSelected(next)
      } else if (onPlay) onPlay(i)
      else playContext({ tracks, index: i, name: contextName })
    },
    menu: (e, i) => openMenu(e, tracks[i], selected.has(i)
      ? { playlistId, many }
      : { playlistId, index: indexOf?.(i) ?? i, select: () => start(i) }),
    like,
    openAlbum: (id) => navigate({ kind: 'collection', id }),
    drop,
  }

  return (
    <div className="flex flex-col gap-0.5">
      {(all ? tracks : tracks.slice(0, FIRST_ROWS)).map((tr, i) => {
        const active = current?.id === tr.id || current?.clip === tr.id
        return <Row
          key={`${tr.id}-${i}`}
          tr={tr}
          i={i}
          group={group}
          showAlbum={showAlbum}
          active={active}
          playing={isPlaying && active}
          liked={likedIds.has(tr.id)}
          selected={selected.has(i)}
          over={over === i}
          movable={!!onReorder}
          download={downloads[tr.id]}
          act={act}
        />
      })}
      {rows.length > 0 && <SelectionBar {...many} playlistId={playlistId} />}
    </div>
  )
}

/** What to do with the selected songs, floating above the player. */
function SelectionBar({ tracks, indexes, done, playlistId }: { tracks: Track[]; indexes: number[]; done: () => void; playlistId?: string }) {
  const likedIds = useAtomValue(likedIdsAtom)
  const setLiked = useSetAtom(setLikedAtom)
  const addToQueue = useSetAtom(addToQueueAtom)
  const remove = useSetAtom(removeFromPlaylistAtom)
  const openMenu = useOpenMenu()
  const t = useT()
  const liked = tracks.every((tr) => likedIds.has(tr.id))
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') done() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [done])
  const btn = 'w-9 h-9 hover:bg-white/[0.07]'
  // In the body: the page fades out at the bottom, this bar must not.
  return createPortal(
    <div role="toolbar" aria-label={t('sel.count', { n: tracks.length })} className="ctx-menu fixed inset-x-0 mx-auto w-fit bottom-[98px] z-40 h-12 pl-5 pr-1.5 rounded-full flex items-center gap-0.5 text-zs-text fade-in">
      <span title={t('sel.tip')} className="text-sm font-semibold tabular-nums mr-3">{t('sel.count', { n: tracks.length })}</span>
      <IconBtn title={t('menu.addQueue')} onClick={() => { addToQueue(tracks); done() }} className={btn}><ListEnd className="w-[18px] h-[18px]" /></IconBtn>
      <IconBtn title={t('menu.addPlaylist')} onClick={(e) => openMenu(e, tracks[0], { many: { tracks, indexes, done, pick: true } })} className={btn}><ListPlus className="w-[18px] h-[18px]" /></IconBtn>
      <IconBtn title={t(liked ? 'menu.unlike' : 'menu.like')} active={liked} onClick={() => { setLiked({ tracks, on: !liked }); done() }} className={btn}><Heart className="w-[18px] h-[18px]" fill={liked ? 'currentColor' : 'none'} /></IconBtn>
      <DownloadAll tracks={tracks.filter((tr) => !tr.thumbnail.startsWith('zsa://cover/'))} className={btn} icon="w-[18px] h-[18px]" />
      {playlistId && <IconBtn title={t('menu.removePlaylist')} onClick={() => { remove({ id: playlistId, indexes }); done() }} className={btn}><Trash className="w-[18px] h-[18px]" /></IconBtn>}
      <span className="w-px h-5 bg-white/10 mx-1" />
      <IconBtn title={t('sel.clear')} onClick={done} className={btn}><X className="w-[18px] h-[18px]" /></IconBtn>
    </div>,
    document.body,
  )
}
