import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import { X } from 'lucide-react'
import {
  panelAtom, contextAtom, userQueueAtom, currentTrackAtom, jumpQueueAtom, jumpContextAtom, removeQueuedAtom,
  removeUpcomingAtom, clearQueueAtom, clearAllAtom, upcomingAtom, settingsAtom, moveQueuedAtom, moveUpcomingAtom,
} from '../store/player'
import { Cover, IconBtn, ArtistLink, useOpenMenu, dragProps, useReorder } from './ui'
import { useT } from '../i18n'
import { LyricsView, TranslateMenu, KaraokeButton } from './Lyrics'
import type { Track } from '../types'

function QueueRow({ track, onPlay, onRemove, drag }: { track: Track; onPlay: () => void; onRemove: () => void; drag?: React.HTMLAttributes<HTMLDivElement> & { over?: boolean } }) {
  const openMenu = useOpenMenu()
  const t = useT()
  const { over, ...dnd } = drag ?? {}
  return (
    <div
      {...dnd}
      className={`track-row group flex items-center gap-3 p-1.5 cursor-pointer ${over ? 'drop-line' : ''}`}
      onClick={onPlay}
      onMouseEnter={() => window.zsound.prefetch(track.id)}
      onContextMenu={(e) => openMenu(e, track)}
    >
      <Cover src={track.thumbnail} size={96} className="w-10 h-10" rounded="rounded-lg" />
      <div className="min-w-0 flex-1">
        <div className="text-sm text-zs-text truncate hl">{track.title}</div>
        <ArtistLink track={track} />
      </div>
      <IconBtn title={t('queue.remove')} onClick={(e) => { e.stopPropagation(); onRemove() }} className="w-7 h-7 opacity-0 group-hover:opacity-100">
        <X className="w-4 h-4" />
      </IconBtn>
    </div>
  )
}

function SectionTitle({ title, sub, onClear }: { title: string; sub?: string; onClear?: () => void }) {
  const t = useT()
  return (
    <div className="flex items-baseline justify-between mb-2 px-1.5 gap-2">
      <h3 className="text-[13px] font-semibold text-zs-text flex-shrink-0">{title}</h3>
      {sub && <span className="flex-1 min-w-0 text-xs text-zs-muted truncate">{sub}</span>}
      {onClear && <button type="button" onClick={onClear} className="text-xs text-zs-muted hover:text-zs-text flex-shrink-0">{t('queue.clear')}</button>}
    </div>
  )
}

function QueuePanel() {
  const current = useAtomValue(currentTrackAtom)
  const queue = useAtomValue(userQueueAtom)
  const context = useAtomValue(contextAtom)
  const jumpQueue = useSetAtom(jumpQueueAtom)
  const jumpContext = useSetAtom(jumpContextAtom)
  const removeQueued = useSetAtom(removeQueuedAtom)
  const removeUpcoming = useSetAtom(removeUpcomingAtom)
  const clearQueue = useSetAtom(clearQueueAtom)
  const autoplay = useAtomValue(settingsAtom).autoplay
  const moveQueued = useSetAtom(moveQueuedAtom)
  const moveUpcoming = useSetAtom(moveUpcomingAtom)
  const queueDrop = useReorder('queue', (from, to) => moveQueued({ from, to }))
  const upDrop = useReorder('upcoming', (from, to) => moveUpcoming({ from, to }))
  const t = useT()
  const upcoming = context.tracks.slice(context.index + 1)

  return (
    <div className="flex flex-col gap-5">
      {current && (
        <section>
          <SectionTitle title={t('queue.nowPlaying')} />
          <div className="track-row active flex items-center gap-3 p-2">
            <Cover src={current.thumbnail} size={96} className="w-11 h-11" rounded="rounded-lg" />
            <div className="min-w-0">
              <div className="text-sm text-zs-accent-light font-medium truncate">{current.title}</div>
              <ArtistLink track={current} />
            </div>
          </div>
        </section>
      )}

      {queue.length > 0 && (
        <section>
          <SectionTitle title={t('queue.yours')} onClear={() => clearQueue()} />
          <div className="flex flex-col gap-0.5">
            {queue.map((tr, i) => (
              <QueueRow
                key={`q-${tr.id}-${i}`}
                track={tr}
                onPlay={() => jumpQueue(i)}
                onRemove={() => removeQueued(i)}
                drag={{ ...dragProps(tr, 'queue', i), ...queueDrop.props(i), over: queueDrop.over === i }}
              />
            ))}
          </div>
        </section>
      )}

      <section>
        <SectionTitle
          title={t('queue.nextUp')}
          sub={context.name}
        />
        {upcoming.length === 0 && <p className="text-xs text-zs-muted px-1">{t(autoplay || context.mixSeed ? 'queue.autoplayHint' : 'queue.empty')}</p>}
        <div className="flex flex-col gap-0.5">
          {upcoming.map((tr, i) => {
            const pos = context.index + 1 + i
            return (
              <QueueRow
                key={`c-${tr.id}-${pos}`}
                track={tr}
                onPlay={() => jumpContext(pos)}
                onRemove={() => removeUpcoming(pos)}
                drag={{ ...dragProps(tr, 'upcoming', pos), ...upDrop.props(pos), over: upDrop.over === pos }}
              />
            )
          })}
        </div>
      </section>
    </div>
  )
}

export default function RightPanel() {
  const [panel, setPanel] = useAtom(panelAtom)
  const clearAll = useSetAtom(clearAllAtom)
  const waiting = useAtomValue(upcomingAtom).length > 0
  const t = useT()
  if (panel === 'none') return null
  return (
    <aside className="inspector w-80 flex-shrink-0 flex flex-col overflow-hidden slide-in">
      <div className="flex items-center justify-between gap-2 px-4 h-12 flex-shrink-0">
        <h2 className="text-sm font-semibold text-zs-text truncate min-w-0">{t(panel === 'queue' ? 'player.queue' : 'player.lyrics')}</h2>
        {panel === 'lyrics' && <div className="ml-auto flex items-center gap-1.5 shrink-0"><KaraokeButton /><TranslateMenu /></div>}
        {panel === 'queue' && waiting && <button type="button" onClick={() => clearAll()} className="ml-auto text-xs text-zs-muted hover:text-zs-text shrink-0">{t('queue.clearAll')}</button>}
        <IconBtn title={t('panel.close')} onClick={() => setPanel('none')} className="w-7 h-7">
          <X className="w-4 h-4" />
        </IconBtn>
      </div>
      <div className="edge-fade flex-1 overflow-y-auto scrollbar-thin px-3 pt-4 pb-[var(--dock)]">
        {panel === 'queue' ? <QueuePanel /> : <LyricsView />}
      </div>
    </aside>
  )
}
