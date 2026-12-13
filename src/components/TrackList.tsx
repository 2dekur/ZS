import { useEffect } from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { Heart, Ellipsis, Play, AudioLines, CircleArrowDown } from 'lucide-react'
import {
  playContextAtom, currentTrackAtom, isPlayingAtom, likedIdsAtom, toggleLikeAtom, navigateAtom, downloadsAtom,
} from '../store/player'
import { Cover, formatTime, useOpenMenu, ArtistLink, dragProps, useReorder, LosslessTag } from './ui'
import { useT } from '../i18n'
import type { Track } from '../types'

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

export default function TrackList({ tracks, contextName = '', onPlay, playlistId, showAlbum = true, onReorder, indexOf }: Props) {
  const group = playlistId ? `pl:${playlistId}` : 'list'
  const { over, props: dropProps } = useReorder(group, onReorder)
  // The first songs of a list are the likely next click: get them ready so they start at once (hover covers the rest).
  const firstIds = tracks.slice(0, 3).map((t) => t.id).join(',')
  useEffect(() => { for (const id of firstIds.split(',').filter(Boolean)) window.zsound.prefetch(id) }, [firstIds])
  const playContext = useSetAtom(playContextAtom)
  const current = useAtomValue(currentTrackAtom)
  const isPlaying = useAtomValue(isPlayingAtom)
  const likedIds = useAtomValue(likedIdsAtom)
  const toggleLike = useSetAtom(toggleLikeAtom)
  const navigate = useSetAtom(navigateAtom)
  const openMenu = useOpenMenu()
  const downloads = useAtomValue(downloadsAtom)
  const t = useT()
  const cols = showAlbum ? 'grid-cols-[2rem_minmax(0,5fr)_minmax(0,3fr)_2rem_3rem_2rem]' : 'grid-cols-[2rem_minmax(0,1fr)_2rem_3rem_2rem]'

  return (
    <div className="flex flex-col gap-0.5">
      {tracks.map((tr, i) => {
        const active = current?.id === tr.id
        const liked = likedIds.has(tr.id)
        return (
          <div
            key={`${tr.id}-${i}`}
            {...dragProps(tr, group, i)}
            {...dropProps(i)}
            className={`track-row group grid ${cols} items-center gap-4 px-3.5 py-2 cursor-pointer ${active ? 'active' : ''} ${over === i ? 'drop-line' : ''}`}
            onClick={() => (onPlay ? onPlay(i) : playContext({ tracks, index: i, name: contextName }))}
            onMouseEnter={() => window.zsound.prefetch(tr.id)}
            onContextMenu={(e) => openMenu(e, tr, { playlistId, index: indexOf ? indexOf(i) : i })}
          >
            <div className="text-xs text-zs-muted text-center tabular-nums">
              {active && isPlaying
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
                  ? <span className="hover:text-zs-accent-light hover:underline" onClick={(e) => { e.stopPropagation(); navigate({ kind: 'collection', id: tr.albumId! }) }}>{tr.album}</span>
                  : tr.album}
              </div>
            )}
            <button
              type="button"
              title={t(liked ? 'menu.unlike' : 'menu.like')}
              aria-label={t(liked ? 'menu.unlike' : 'menu.like')}
              onClick={(e) => { e.stopPropagation(); toggleLike(tr) }}
              className={`justify-self-center transition-opacity ${liked ? 'text-zs-accent-light' : 'text-zs-muted hover:text-zs-accent-light opacity-0 group-hover:opacity-100'}`}
            >
              <Heart className="w-4 h-4" fill={liked ? 'currentColor' : 'none'} />
            </button>
            <div className="text-xs text-zs-muted tabular-nums text-right flex items-center justify-end gap-1.5">
              {downloads[tr.id]?.status === 'done' && <CircleArrowDown className="w-3.5 h-3.5 text-zs-accent-light" aria-label={t('dl.done')} />}
              {downloads[tr.id]?.status === 'downloading' && <span className="text-[10px] text-zs-accent-light">{downloads[tr.id].progress ?? 0}%</span>}
              {tr.duration ? formatTime(tr.duration) : ''}
            </div>
            <button
              type="button"
              title={t('menu.more')}
              aria-label={t('menu.more')}
              onClick={(e) => openMenu(e, tr, { playlistId, index: indexOf ? indexOf(i) : i })}
              className="justify-self-center text-zs-muted hover:text-zs-accent-light opacity-0 group-hover:opacity-100"
            >
              <Ellipsis className="w-4 h-4" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
