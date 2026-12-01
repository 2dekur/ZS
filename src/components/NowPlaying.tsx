// Full-screen Now Playing: big cover, controls and synced lyrics. Esc or the arrow closes it.
import { useEffect } from 'react'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import { Play, Pause, SkipBack, SkipForward, Heart, ChevronDown, LoaderCircle, Captions } from 'lucide-react'
import { nowPlayingOpenAtom, currentTrackAtom, isPlayingAtom, isBufferingAtom, likedIdsAtom, toggleLikeAtom, settingsAtom } from '../store/player'
import { next, previous } from '../audio/controller'
import { Seekbar } from './Player'
import { LyricsView, TranslateMenu, KaraokeButton } from './Lyrics'
import { Cover, IconBtn, ArtistLink, sized } from './ui'
import { useT } from '../i18n'

export default function NowPlaying() {
  const [open, setOpen] = useAtom(nowPlayingOpenAtom)
  const track = useAtomValue(currentTrackAtom)
  const [isPlaying, setIsPlaying] = useAtom(isPlayingAtom)
  const buffering = useAtomValue(isBufferingAtom)
  const liked = useAtomValue(likedIdsAtom).has(track?.id ?? '')
  const toggleLike = useSetAtom(toggleLikeAtom)
  const [settings, setSettings] = useAtom(settingsAtom)
  const only = settings.lyricsOnly === true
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

  if (!open || !track) return null
  return (
    <div className="fixed inset-0 z-[60] overflow-hidden bg-[#05070d] text-zs-text select-none fade-in" role="dialog" aria-label={t('np.open')}>
      <div className="np-backdrop" style={{ backgroundImage: `url("${sized(track.thumbnail, 120)}")` }} />
      <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-black/60" />

      <IconBtn title={`${t('np.close')} (Esc)`} onClick={() => setOpen(false)} className="absolute top-5 left-5 w-10 h-10 bg-white/[0.06] hover:bg-white/10 z-10">
        <ChevronDown className="w-6 h-6" />
      </IconBtn>

      {only && (
        <div className="absolute top-6 left-20 right-[22rem] z-10 min-w-0">
          <div className="text-lg font-semibold truncate">{track.title}</div>
          <ArtistLink track={track} className="text-sm text-zs-muted truncate" />
        </div>
      )}

      {/* Positioned by a wrapper: TranslateMenu is `relative` itself, which would beat `absolute` here. */}
      <div className="absolute top-5 right-6 z-10 flex items-center gap-2">
        <button
          type="button"
          aria-pressed={only}
          title={t(only ? 'ly.withCover' : 'ly.only')}
          aria-label={t(only ? 'ly.withCover' : 'ly.only')}
          onClick={() => setSettings((s) => ({ ...s, lyricsOnly: !only }))}
          className={`chip w-8 h-8 !p-0 shrink-0 inline-flex items-center justify-center ${only ? 'on' : ''}`}
        >
          <Captions className="w-4 h-4" />
        </button>
        <KaraokeButton />
        <TranslateMenu />
      </div>

      <div className={`relative h-full grid items-center ${only ? 'grid-cols-1 px-[14vw] py-[6vh]' : 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-16 px-[6vw] py-[8vh]'}`}>
        <div className={`flex flex-col items-center gap-7 min-w-0 ${only ? 'hidden' : ''}`}>
          <Cover key={track.id} src={track.thumbnail} size={1080} className="cover-in w-[min(52vh,34vw)] aspect-square shadow-2xl" rounded="rounded-3xl" />
          <div className="w-[min(52vh,34vw)] min-w-0">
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
            <div className="flex items-center justify-center gap-8 mt-3">
              <IconBtn title={t('player.prev')} onClick={previous} className="w-12 h-12">
                <SkipBack className="w-7 h-7" fill="currentColor" />
              </IconBtn>
              <button
                type="button"
                aria-label={t(isPlaying ? 'player.pause' : 'player.play')}
                onClick={() => setIsPlaying((p) => !p)}
                className="btn-primary w-16 h-16"
              >
                {buffering && isPlaying
                  ? <LoaderCircle className="w-7 h-7 animate-spin" />
                  : isPlaying ? <Pause className="w-7 h-7" fill="currentColor" /> : <Play className="w-7 h-7 ml-1" fill="currentColor" />}
              </button>
              <IconBtn title={t('player.next')} onClick={next} className="w-12 h-12">
                <SkipForward className="w-7 h-7" fill="currentColor" />
              </IconBtn>
            </div>
          </div>
        </div>

        <div className="h-full overflow-y-auto scrollbar-none np-fade min-w-0 pr-4">
          <LyricsView big />
        </div>
      </div>
    </div>
  )
}
