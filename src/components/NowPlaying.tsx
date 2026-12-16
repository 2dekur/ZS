// Full-screen Now Playing: big cover, controls and synced lyrics. Esc or the arrow closes it.
import { useEffect, useState } from 'react'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import { SkipBack, SkipForward, Heart, ChevronDown, Captions } from 'lucide-react'
import { nowPlayingOpenAtom, currentTrackAtom, likedIdsAtom, toggleLikeAtom, settingsAtom, clipAtom } from '../store/player'
import { next, previous, showClip, hideClip } from '../audio/controller'
import { Seekbar, PlayButton, VolumeControl } from './Player'
import EngineMenu from './EngineMenu'
import { LyricsView, TranslateMenu, KaraokeButton } from './Lyrics'
import ClipVideo from './ClipVideo'
import { Cover, IconBtn, ArtistLink, sized } from './ui'
import { useT } from '../i18n'

export default function NowPlaying() {
  const [open, setOpen] = useAtom(nowPlayingOpenAtom)
  const track = useAtomValue(currentTrackAtom)
  const liked = useAtomValue(likedIdsAtom).has(track?.id ?? '')
  const toggleLike = useSetAtom(toggleLikeAtom)
  const [settings, setSettings] = useAtom(settingsAtom)
  const clip = useAtomValue(clipAtom)
  const only = settings.lyricsOnly === true && !clip
  const t = useT()

  // The window follows the overlay: full screen while it is open.
  useEffect(() => {
    if (!open) return
    window.zsound.toggleFullscreen(true)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.zsound.toggleFullscreen(false)
    }
  }, [open, setOpen])

  // Does this song have a music video? Asked only here, when it can be shown.
  const [found, setFound] = useState<{ track: string; clip: string | null } | null>(null)
  const id = open ? track?.id : undefined
  const known = track?.clip ?? (track?.video ? track.id : undefined)
  useEffect(() => {
    if (!id) return
    let live = true
    void window.zsound.clipOf(id, known).then((c) => { if (live) setFound({ track: id, clip: c }) })
    return () => { live = false }
  }, [id, known])
  const available = found && found.track === id ? found.clip : null

  if (!open || !track) return null
  // With a video: all the height the title and the buttons (19rem) leave, so they are never pushed off the screen.
  const width = clip ? 'w-[min(92vw,calc((100vh-19rem)*16/9))]' : 'w-[min(52vh,34vw)]'
  return (
    <div className="fixed inset-0 z-[60] overflow-hidden bg-zs-bg text-zs-text select-none fade-in" role="dialog" aria-label={t('np.open')}>
      <div className="np-backdrop" style={{ backgroundImage: `url("${sized(track.thumbnail, 120)}")` }} />
      <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-black/60" />

      <IconBtn title={`${t('np.close')} (Esc)`} onClick={() => setOpen(false)} className="absolute top-5 left-5 w-10 h-10 bg-white/[0.06] hover:bg-white/10 z-10">
        <ChevronDown className="w-6 h-6" />
      </IconBtn>

      {available && (
        <div className="absolute top-5 left-1/2 -translate-x-1/2 z-10 flex gap-1 p-1 rounded-full bg-white/[0.06]" role="group">
          <button type="button" aria-pressed={!clip} onClick={hideClip} className={`chip ${clip ? '!bg-transparent' : 'on'}`}>{t('np.sound')}</button>
          <button type="button" aria-pressed={!!clip} onClick={() => showClip(available)} className={`chip ${clip ? 'on' : '!bg-transparent'}`}>{t('np.clip')}</button>
        </div>
      )}

      {only && (
        <div className="absolute top-6 left-20 right-[22rem] z-10 min-w-0">
          <div className="text-lg font-semibold truncate">{track.title}</div>
          <ArtistLink track={track} className="text-sm text-zs-muted truncate" />
        </div>
      )}

      {/* Positioned by a wrapper: TranslateMenu is `relative` itself, which would beat `absolute` here. */}
      <div className="absolute top-5 right-6 z-10 flex items-center gap-2">
        {!clip && <button
          type="button"
          aria-pressed={only}
          title={t(only ? 'ly.withCover' : 'ly.only')}
          aria-label={t(only ? 'ly.withCover' : 'ly.only')}
          onClick={() => setSettings((s) => ({ ...s, lyricsOnly: !only }))}
          className={`chip w-8 h-8 !p-0 shrink-0 inline-flex items-center justify-center ${only ? 'on' : ''}`}
        >
          <Captions className="w-4 h-4" />
        </button>}
        <KaraokeButton />
        {!clip && <TranslateMenu />}
      </div>

      <div className={`relative h-full grid items-center ${clip ? 'grid-cols-1 px-[4vw] pt-[4.5rem] pb-6' : only ? 'grid-cols-1 px-[14vw] py-[6vh]' : 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-16 px-[6vw] py-[8vh]'}`}>
        <div className={`flex flex-col items-center min-w-0 ${clip ? 'gap-4' : 'gap-7'} ${only ? 'hidden' : ''}`}>
          {clip
            ? <ClipVideo key={clip} id={clip} />
            : <Cover key={track.id} src={track.thumbnail} size={1080} className={`cover-in ${width} aspect-square shadow-2xl`} rounded="rounded-3xl" />}
          <div className={`${width} min-w-0`}>
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-3xl font-semibold truncate">{track.title}</div>
                <ArtistLink track={track} className="text-lg text-zs-muted truncate" />
              </div>
              <IconBtn title={t(liked ? 'menu.unlike' : 'menu.like')} active={liked} onClick={() => toggleLike(track)} className="w-10 h-10">
                <Heart className="w-6 h-6" fill={liked ? 'currentColor' : 'none'} />
              </IconBtn>
            </div>
            <div className="mt-4"><Seekbar /></div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 mt-3">
              <EngineMenu />
              <div className="flex items-center gap-3">
                <IconBtn title={t('player.prev')} onClick={previous} className="w-12 h-12">
                  <SkipBack className="w-7 h-7" fill="currentColor" />
                </IconBtn>
                <PlayButton className="w-16 h-16" icon="w-7 h-7" />
                <IconBtn title={t('player.next')} onClick={next} className="w-12 h-12">
                  <SkipForward className="w-7 h-7" fill="currentColor" />
                </IconBtn>
              </div>
              <div className="flex items-center justify-end gap-1 min-w-0"><VolumeControl slider="flex-1 min-w-0 max-w-[140px]" /></div>
            </div>
          </div>
        </div>

        {/* The words follow the song, not a video with its own intro and scenes. */}
        {!clip && (
          <div className="h-full overflow-y-auto scrollbar-none np-fade min-w-0 pr-4">
            <LyricsView big />
          </div>
        )}
      </div>
    </div>
  )
}
