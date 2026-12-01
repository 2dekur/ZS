import { useEffect, useRef, useState, useLayoutEffect } from 'react'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import { ListStart, ListEnd, Radio, Heart, ListPlus, Disc3, Trash, Plus, ChevronLeft, UserRound, CircleArrowDown, PencilLine } from 'lucide-react'
import {
  contextMenuAtom, playNextAtom, addToQueueAtom, likedIdsAtom, toggleLikeAtom, playlistsAtom,
  addToPlaylistAtom, createPlaylistAtom, removeFromPlaylistAtom, navigateAtom, playMixAtom, showToastAtom,
  downloadsAtom, settingsAtom, editLocalAtom,
} from '../store/player'
import { useT } from '../i18n'

function Item({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="group w-full flex items-center gap-3 px-3 py-2 text-sm text-zs-text rounded-lg hover:bg-white/[0.07] text-left">
      <span className="w-4 h-4 text-zs-muted flex items-center hl">{icon}</span>
      <span className="truncate hl">{label}</span>
    </button>
  )
}

export default function ContextMenu() {
  const [menu, setMenu] = useAtom(contextMenuAtom)
  const [pickPlaylist, setPickPlaylist] = useState(false)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const ref = useRef<HTMLDivElement>(null)
  const likedIds = useAtomValue(likedIdsAtom)
  const playlists = useAtomValue(playlistsAtom)
  const playNext = useSetAtom(playNextAtom)
  const addToQueue = useSetAtom(addToQueueAtom)
  const setEditLocal = useSetAtom(editLocalAtom)
  const toggleLike = useSetAtom(toggleLikeAtom)
  const addToPlaylist = useSetAtom(addToPlaylistAtom)
  const createPlaylist = useSetAtom(createPlaylistAtom)
  const removeFromPlaylist = useSetAtom(removeFromPlaylistAtom)
  const navigate = useSetAtom(navigateAtom)
  const playMix = useSetAtom(playMixAtom)
  const toast = useSetAtom(showToastAtom)
  const downloads = useAtomValue(downloadsAtom)
  const quality = useAtomValue(settingsAtom).quality
  const t = useT()

  useEffect(() => {
    if (!menu) return
    setPickPlaylist(false)
    const close = (e: Event) => {
      if (e instanceof MouseEvent && ref.current?.contains(e.target as Node)) return
      setMenu(null)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null) }
    window.addEventListener('mousedown', close)
    window.addEventListener('wheel', close, { passive: true })
    window.addEventListener('blur', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('wheel', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu, setMenu])

  useLayoutEffect(() => {
    if (!menu || !ref.current) return
    const r = ref.current.getBoundingClientRect()
    setPos({
      x: Math.min(menu.x, window.innerWidth - r.width - 8),
      y: Math.min(menu.y, window.innerHeight - r.height - 8),
    })
  }, [menu, pickPlaylist])

  if (!menu) return null
  const { track, playlistId, index } = menu
  const done = (fn: () => void) => () => { fn(); setMenu(null) }
  const liked = likedIds.has(track.id)
  const isLocal = track.thumbnail.startsWith('zsa://cover/')

  return (
    <div
      ref={ref}
      role="menu"
      className="ctx-menu fixed z-50 w-64 p-1.5 rounded-2xl fade-in"
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {pickPlaylist ? (
        <>
          <Item icon={<ChevronLeft className="w-4 h-4" />} label={t('menu.back')} onClick={() => setPickPlaylist(false)} />
          <div className="h-px bg-white/10 my-1" />
          <Item icon={<Plus className="w-4 h-4" />} label={t('lib.newPlaylist')} onClick={done(() => {
            createPlaylist({ name: t('lib.myPlaylist', { n: playlists.length + 1 }), tracks: [track] })
            toast(t('toast.playlistCreated'))
          })} />
          <div className="max-h-60 overflow-y-auto scrollbar-thin">
            {playlists.map((p) => (
              <Item key={p.id} icon={<ListPlus className="w-4 h-4" />} label={p.name} onClick={done(() => addToPlaylist({ id: p.id, track }))} />
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="px-3 pt-1.5 pb-2 text-xs text-zs-muted truncate">{track.title} · {track.artist}</div>
          {/* Music on this PC: already offline, and YouTube radios don't know it. */}
          <Item icon={<ListStart className="w-4 h-4" />} label={t('menu.playNext')} onClick={done(() => playNext(track))} />
          <Item icon={<ListEnd className="w-4 h-4" />} label={t('menu.addQueue')} onClick={done(() => addToQueue(track))} />
          {!isLocal && (
            <Item icon={<Radio className="w-4 h-4" />} label={t('menu.radio')} onClick={done(() => {
              toast(t('toast.radio', { t: track.title }))
              playMix(track)
            })} />
          )}
          <div className="h-px bg-white/10 my-1" />
          <Item icon={<Heart className="w-4 h-4" fill={liked ? 'currentColor' : 'none'} />} label={t(liked ? 'menu.unlike' : 'menu.like')} onClick={done(() => toggleLike(track))} />
          <Item icon={<ListPlus className="w-4 h-4" />} label={t('menu.addPlaylist')} onClick={() => setPickPlaylist(true)} />
          {isLocal ? null : downloads[track.id]?.status === 'done'
            ? <Item icon={<Trash className="w-4 h-4" />} label={t('dl.remove')} onClick={done(() => window.zsound.removeDownload(track.id))} />
            : <Item icon={<CircleArrowDown className="w-4 h-4" />} label={t('dl.download')} onClick={done(() => window.zsound.download([track], quality))} />}
          {isLocal && <Item icon={<PencilLine className="w-4 h-4" />} label={t('loc.edit')} onClick={done(() => setEditLocal(track))} />}
          {playlistId && index != null && (
            <Item icon={<Trash className="w-4 h-4" />} label={t('menu.removePlaylist')} onClick={done(() => removeFromPlaylist({ id: playlistId, index }))} />
          )}
          {track.artistIds && track.artistIds.length > 1
            ? track.artist.split(', ').map((name, i) => track.artistIds![i] && (
              <Item key={track.artistIds![i]} icon={<UserRound className="w-4 h-4" />} label={name} onClick={done(() => navigate({ kind: 'artist', id: track.artistIds![i] }))} />
            ))
            : track.artistId && (
              <Item icon={<UserRound className="w-4 h-4" />} label={t('menu.artist')} onClick={done(() => navigate({ kind: 'artist', id: track.artistId! }))} />
            )}
          {track.albumId && (
            <Item icon={<Disc3 className="w-4 h-4" />} label={t('menu.album')} onClick={done(() => navigate({ kind: 'collection', id: track.albumId! }))} />
          )}
        </>
      )}
    </div>
  )
}
