import { useSetAtom } from 'jotai'
import { Play } from 'lucide-react'
import { navigateAtom } from '../store/player'
import { Cover, useOpenMenu, useOnScreen, isYtEditorial, cleanSubtitle } from './ui'
import { useT } from '../i18n'
import type { Track, Collection } from '../types'

function PlayFab({ onClick }: { onClick: (e: React.MouseEvent) => void }) {
  const t = useT()
  return (
    <button
      type="button"
      aria-label={t('player.play')}
      onClick={onClick}
      className="btn-primary absolute right-2 bottom-2 w-10 h-10 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all"
    >
      <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
    </button>
  )
}

export function TrackCard({ track, onPlay }: { track: Track; onPlay: () => void }) {
  const openMenu = useOpenMenu()
  const ref = useOnScreen(track.id)
  return (
    <div
      ref={ref}
      data-track={track.id}
      className="card lift group w-44 flex-shrink-0 p-3 cursor-pointer"
      onClick={onPlay}
      onMouseEnter={() => window.zsound.prefetch(track.id)}
      onPointerDown={() => window.zsound.prefetch(track.id)}
      onContextMenu={(e) => openMenu(e, track)}
    >
      <div className="relative mb-2 overflow-hidden rounded-xl">
        <Cover src={track.thumbnail} size={320} className="cover-zoom w-full aspect-square" rounded="rounded-xl" />
        <PlayFab onClick={(e) => { e.stopPropagation(); onPlay() }} />
      </div>
      <div className="text-sm text-zs-text truncate hl">{track.title}</div>
      <div className="text-xs text-zs-muted truncate">{track.artist}</div>
    </div>
  )
}

// Opens what the id points to: artist (UC…), album (MPRE…) or playlist (VL…).
export function CollectionCard({ item }: { item: Collection }) {
  const navigate = useSetAtom(navigateAtom)
  const artist = item.id.startsWith('UC')
  const warmPage = () => {
    if (artist) void window.zsound.artist(item.id).catch(() => {})
    else if (item.id.startsWith('MPRE') || item.id.startsWith('VL') || item.id.startsWith('PL') || item.id.startsWith('OLAK')) {
      void window.zsound.collection(item.id).catch(() => {})
    }
  }
  return (
    <div
      className={`card lift group w-44 flex-shrink-0 p-3 cursor-pointer ${artist ? 'text-center' : ''}`}
      onMouseEnter={warmPage}
      onClick={() => navigate(artist ? { kind: 'artist', id: item.id } : { kind: 'collection', id: item.id })}
    >
      <div className={`relative mb-2 overflow-hidden ${artist ? 'rounded-full' : 'rounded-xl'}`}>
        <div>
          <Cover src={item.thumbnail} size={320} yt={isYtEditorial(item.id)} className="cover-zoom w-full aspect-square" rounded={artist ? 'rounded-full' : 'rounded-xl'} />
        </div>
      </div>
      <div className="text-sm text-zs-text truncate hl">{item.title}</div>
      <div className="text-xs text-zs-muted line-clamp-2">{cleanSubtitle(item.subtitle)}</div>
    </div>
  )
}

export function Row({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-[22px] font-semibold text-zs-text mb-4 px-1">{title}</h2>
      <div className="row-fade flex gap-2 overflow-x-auto pb-2 scrollbar-thin -mx-1 pr-10">{children}</div>
    </section>
  )
}
