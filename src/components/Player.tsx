import { useEffect, useRef, useState } from 'react'
import { atom, useAtom, useAtomValue, useSetAtom } from 'jotai'
import {
  Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Repeat1, Heart, Volume2, Volume1, VolumeX,
  ListMusic, MicVocal, PictureInPicture2, Moon, Maximize2, Ellipsis,
} from 'lucide-react'
import {
  currentTrackAtom, isPlayingAtom, isBufferingAtom, volumeAtom, mutedAtom, shuffleAtom, repeatAtom,
  toggleShuffleAtom, cycleRepeatAtom, likedIdsAtom, toggleLikeAtom, panelAtom, streamMetaAtom, navigateAtom,
  sleepAtom, settingsAtom, showToastAtom, nowPlayingOpenAtom,
} from '../store/player'
import { events, current, outputRate } from '../audio/engine'
import { next, previous, seek } from '../audio/controller'
import { Cover, IconBtn, formatTime, useOpenMenu, ArtistLink, fileSpec, isHiRes } from './ui'
import { useT } from '../i18n'

function useClock() {
  const [time, setTime] = useState(current().currentTime)
  const [duration, setDuration] = useState(current().duration || 0)
  const [buffered, setBuffered] = useState(0)

  useEffect(() => {
    const onTime = () => {
      const a = current()
      setTime(a.currentTime)
      setBuffered(a.buffered.length ? a.buffered.end(a.buffered.length - 1) : 0)
    }
    const onDur = () => setDuration(Number.isFinite(current().duration) ? current().duration : 0)
    const onEmpty = () => { setTime(0); setBuffered(0) }
    const subs: [string, () => void][] = [['timeupdate', onTime], ['progress', onTime], ['durationchange', onDur], ['emptied', onEmpty]]
    for (const [type, fn] of subs) events.addEventListener(type, fn)
    return () => { for (const [type, fn] of subs) events.removeEventListener(type, fn) }
  }, [])
  return { time, duration, buffered }
}

/** Where the listener holds the progress bar (0 to 1): the times show that place before the song jumps there. */
const dragAtom = atom<number | null>(null)

function Clock({ total }: { total?: boolean }) {
  const { time, duration } = useClock()
  const drag = useAtomValue(dragAtom)
  return (
    <span className={`text-[11px] text-zs-muted w-10 shrink-0 tabular-nums ${total ? '' : 'text-right'}`}>
      {formatTime(total ? duration : drag !== null ? drag * duration : time)}
    </span>
  )
}

/** Progress of the song. `edge`: a thin line on the player's own top edge; else a bar between its two times. */
export function Seekbar({ edge = false }: { edge?: boolean }) {
  const { time, duration, buffered } = useClock()
  const [drag, setDrag] = useAtom(dragAtom)
  const barRef = useRef<HTMLDivElement>(null)

  const pctAt = (clientX: number) => {
    const r = barRef.current!.getBoundingClientRect()
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width))
  }
  const onDown = (e: React.PointerEvent) => {
    if (!duration) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag(pctAt(e.clientX))
  }
  const onMove = (e: React.PointerEvent) => { if (drag !== null) setDrag(pctAt(e.clientX)) }
  const onUp = (e: React.PointerEvent) => {
    if (drag === null) return
    seek(pctAt(e.clientX) * duration)
    events.dispatchEvent(new Event('timeupdate')) // the new place shows at once, even on pause
    setDrag(null)
  }

  const pct = drag ?? (duration ? time / duration : 0)
  const bar = (
    <div ref={barRef} className={`group h-4 flex items-center cursor-pointer ${edge ? 'absolute left-5 right-5 -top-2' : 'relative flex-1'}`} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
      {/* Moved with transforms: four updates a second, none of them lays the page out again. */}
      <div className="seek-track">
        <div className="absolute inset-0 bg-white/10" style={{ transform: `translateX(${duration ? (buffered / duration) * 100 - 100 : -100}%)` }} />
        <div className="absolute inset-0 rounded-full bg-zs-accent-hi" style={{ transform: `translateX(${pct * 100 - 100}%)` }} />
      </div>
      <div className="absolute inset-x-0 pointer-events-none" style={{ transform: `translateX(${pct * 100}%)` }}>
        <div className="w-3 h-3 -ml-1.5 rounded-full bg-white opacity-0 group-hover:opacity-100" />
      </div>
    </div>
  )
  return edge ? bar : <div className="flex items-center gap-2 w-full"><Clock />{bar}<Clock total /></div>
}

/** The play/pause button, shared by the bottom player and the full screen. Loading turns a ring around it. */
export function PlayButton({ className, icon }: { className: string; icon: string }) {
  const track = useAtomValue(currentTrackAtom)
  const [isPlaying, setIsPlaying] = useAtom(isPlayingAtom)
  const loading = useAtomValue(isBufferingAtom) && isPlaying
  const t = useT()
  return (
    <button
      type="button"
      title={`${t(isPlaying ? 'player.pause' : 'player.play')} (Space)`}
      aria-label={t(isPlaying ? 'player.pause' : 'player.play')}
      aria-busy={loading}
      disabled={!track}
      onClick={() => setIsPlaying((p) => !p)}
      className={`play-btn relative shrink-0 disabled:opacity-30 ${className}`}
    >
      {isPlaying ? <Pause className={icon} fill="currentColor" strokeWidth={0} /> : <Play className={`${icon} translate-x-[6%]`} fill="currentColor" />}
      {loading && <span className="play-ring" />}
    </button>
  )
}

// What is used less often, in one small popover: mini player, sleep timer, playback speed.
function MoreMenu() {
  const [open, setOpen] = useState(false)
  const [sleep, setSleep] = useAtom(sleepAtom)
  const setSettings = useSetAtom(settingsAtom)
  const speed = useAtomValue(settingsAtom).speed ?? 1
  const toast = useSetAtom(showToastAtom)
  const ref = useRef<HTMLDivElement>(null)
  const t = useT()
  const active = sleep.at !== null || sleep.endOfTrack

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  const pick = (min: number | 'track' | null) => {
    setSleep(min === null ? { at: null, endOfTrack: false } : min === 'track' ? { at: null, endOfTrack: true } : { at: Date.now() + min * 60_000, endOfTrack: false })
    if (min !== null) toast(min === 'track' ? t('sl.setTrack') : t('sl.set', { n: min }))
    setOpen(false)
  }

  return (
    <div ref={ref} className="relative">
      <IconBtn title={t(active ? 'sl.title' : 'menu.more')} active={active || speed !== 1} onClick={() => setOpen(!open)} className="w-9 h-9">
        {active ? <Moon className="w-[18px] h-[18px]" /> : <Ellipsis className="w-[18px] h-[18px]" />}
      </IconBtn>
      {open && (
        <div className="ctx-menu absolute bottom-11 right-0 w-56 p-1.5 rounded-2xl pop-in z-50">
          <button type="button" onClick={() => { window.zsound.toggleMini(); setOpen(false) }} className="group w-full flex items-center gap-2.5 text-left px-3 py-2 rounded-lg text-sm text-zs-text hover:bg-white/[0.07]">
            <PictureInPicture2 className="w-4 h-4 text-zs-muted" /><span className="hl">{t('player.mini')}</span>
          </button>
          <div className="h-px bg-white/10 my-1" />
          <div className="px-3 pt-1.5 pb-1 text-xs font-semibold text-zs-muted">{t('sl.title')}</div>
          {([null, 15, 30, 45, 60, 'track'] as const).map((m) => {
            const on = m === null ? !active : m === 'track' ? sleep.endOfTrack : false
            return (
              <button key={String(m)} type="button" onClick={() => pick(m)} className={`group w-full text-left px-3 py-1.5 rounded-lg text-sm hover:bg-white/[0.07] ${on ? 'text-zs-accent-light' : 'text-zs-text'}`}>
                <span className="hl">{m === null ? t('sl.off') : m === 'track' ? t('sl.track') : t('sl.min', { n: m })}</span>
              </button>
            )
          })}
          <div className="h-px bg-white/10 my-1" />
          <div className="px-3 pt-1 pb-1 text-xs font-semibold text-zs-muted">{t('sp.title')}</div>
          <div className="flex gap-1 px-2 pb-1.5">
            {[0.75, 1, 1.25, 1.5].map((r) => (
              <button key={r} type="button" onClick={() => setSettings((s) => ({ ...s, speed: r }))} className={`chip flex-1 !px-0 text-center ${speed === r ? 'on' : ''}`}>{r}×</button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** Mute button and volume slider, shared by the bottom player and the full screen. */
export function VolumeControl({ slider = 'w-24' }: { slider?: string }) {
  const [volume, setVolume] = useAtom(volumeAtom)
  const [muted, setMuted] = useAtom(mutedAtom)
  const t = useT()
  const vol = muted ? 0 : volume
  const VolIcon = vol === 0 ? VolumeX : vol < 0.5 ? Volume1 : Volume2
  return (
    <>
      <IconBtn title={`${t(muted ? 'player.unmute' : 'player.mute')} (M)`} onClick={() => setMuted(!muted)} className="w-9 h-9 ml-2 shrink-0">
        <VolIcon className="w-[18px] h-[18px]" />
      </IconBtn>
      <input
        type="range"
        aria-label={t('player.volume')}
        min={0}
        max={1}
        step={0.01}
        value={vol}
        onChange={(e) => { setVolume(Number(e.target.value)); if (muted) setMuted(false) }}
        className={`zs-range ${slider}`}
        style={{ ['--fill' as string]: `${vol * 100}%` }}
      />
    </>
  )
}

export function QualityLabel() {
  const meta = useAtomValue(streamMetaAtom)
  const t = useT()
  if (!meta) return null
  // A file on this PC says what it really is (Lossless, or its own format), not a streaming tier.
  if (meta.engine === 'local') {
    const label = meta.lossless ? t(isHiRes(meta) ? 'q.hires' : 'q.lossless') : fileSpec(meta)
    return (
      <span title={`${fileSpec(meta)} · ${t('loc.title')}${outputRate() ? ` · ${t('q.out', { n: outputRate() / 1000 })}` : ''}`} className="text-[11px] font-medium text-zs-muted whitespace-nowrap">
        {label}
      </span>
    )
  }
  const zs = meta.quality === 'zs'
  const detail = `${meta.codec} ${meta.kbps} kbps · ${meta.sampleRate ? `${meta.sampleRate / 1000} kHz` : ''}${meta.engine === 'zs' ? ' · ZS Engine' : ''}`
  return (
    <span title={detail} className={`whitespace-nowrap font-semibold ${zs ? 'q-badge' : 'text-[11px] !font-medium text-zs-muted'}`}>
      {t(`q.${meta.quality}` as const)}
    </span>
  )
}

export default function Player() {
  const track = useAtomValue(currentTrackAtom)
  const shuffle = useAtomValue(shuffleAtom)
  const repeat = useAtomValue(repeatAtom)
  const toggleShuffle = useSetAtom(toggleShuffleAtom)
  const cycleRepeat = useSetAtom(cycleRepeatAtom)
  const likedIds = useAtomValue(likedIdsAtom)
  const toggleLike = useSetAtom(toggleLikeAtom)
  const [panel, setPanel] = useAtom(panelAtom)
  const navigate = useSetAtom(navigateAtom)
  const setNowPlaying = useSetAtom(nowPlayingOpenAtom)
  const openMenu = useOpenMenu()
  const t = useT()

  const liked = track ? likedIds.has(track.id) : false

  return (
    <div className="player-bar absolute left-4 right-4 bottom-4 z-30 h-[72px] grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center pl-3 pr-5 gap-6">
      <div className="flex items-center gap-3 min-w-0">
        {track && (
          <>
            <Cover key={track.id} src={track.thumbnail} size={120} className="cover-in w-12 h-12" rounded="rounded-[10px]" />
            <div className="min-w-0" onContextMenu={(e) => openMenu(e, track)}>
              <div
                className={`text-sm font-semibold truncate text-zs-text ${track.albumId ? 'hover:underline cursor-pointer' : ''}`}
                onClick={() => track.albumId && navigate({ kind: 'collection', id: track.albumId })}
              >
                {track.title}
              </div>
              <div className="mt-0.5 flex items-center gap-2 min-w-0">
                <ArtistLink track={track} />
                <QualityLabel />
              </div>
            </div>
            <IconBtn title={t(liked ? 'menu.unlike' : 'menu.like')} active={liked} onClick={() => toggleLike(track)} className="w-9 h-9 flex-shrink-0">
              <Heart className="w-[18px] h-[18px]" fill={liked ? 'currentColor' : 'none'} />
            </IconBtn>
          </>
        )}
      </div>

      <div className="flex items-center gap-2">
          <Clock />
          <IconBtn title={t(shuffle ? 'player.shuffleOff' : 'player.shuffleOn')} active={shuffle} onClick={() => toggleShuffle()} className="w-9 h-9">
            <Shuffle className="w-[18px] h-[18px]" />
          </IconBtn>
          <IconBtn title={`${t('player.prev')} (Ctrl+←)`} onClick={previous} disabled={!track} className="w-9 h-9 !text-zs-text">
            <SkipBack className="w-5 h-5" fill="currentColor" />
          </IconBtn>
          <PlayButton className="w-11 h-11 mx-1" icon="w-5 h-5" />
          <IconBtn title={`${t('player.next')} (Ctrl+→)`} onClick={next} disabled={!track} className="w-9 h-9 !text-zs-text">
            <SkipForward className="w-5 h-5" fill="currentColor" />
          </IconBtn>
          <IconBtn title={t('player.repeat')} active={repeat !== 'off'} onClick={() => cycleRepeat()} className="w-9 h-9">
            {repeat === 'one' ? <Repeat1 className="w-[18px] h-[18px]" /> : <Repeat className="w-[18px] h-[18px]" />}
          </IconBtn>
          <Clock total />
      </div>

      <div className="flex items-center justify-end gap-1 min-w-0">
        <IconBtn title={t('player.lyrics')} active={panel === 'lyrics'} onClick={() => setPanel(panel === 'lyrics' ? 'none' : 'lyrics')} className="w-9 h-9">
          <MicVocal className="w-[18px] h-[18px]" />
        </IconBtn>
        <IconBtn title={t('player.queue')} active={panel === 'queue'} onClick={() => setPanel(panel === 'queue' ? 'none' : 'queue')} className="w-9 h-9">
          <ListMusic className="w-[18px] h-[18px]" />
        </IconBtn>
        <IconBtn title={`${t('np.open')} (F)`} disabled={!track} onClick={() => setNowPlaying(true)} className="w-9 h-9">
          <Maximize2 className="w-[18px] h-[18px]" />
        </IconBtn>
        <MoreMenu />
        <VolumeControl />
      </div>
      <Seekbar edge />
    </div>
  )
}
