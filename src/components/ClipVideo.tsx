// The picture of a music video. Its sound plays on the normal player (volume, EQ, seek bar…): this muted video follows it.
import { useEffect, useRef, useState } from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import * as engine from '../audio/engine'
import { hideClip } from '../audio/controller'
import { clipSizeAtom, settingsAtom, showToastAtom } from '../store/player'
import { useT } from '../i18n'

// The usual name of a picture size: a 1920x800 or a vertical 1080x1920 video is "1080p" too.
const sizeName = (w: number, h: number) => {
  const p = Math.max((w * 9) / 16, Math.min(w, h))
  return [1080, 720, 480, 360, 240, 144].reduce((a, b) => (Math.abs(b - p) < Math.abs(a - p) ? b : a))
}

export default function ClipVideo({ id }: { id: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [ratio, setRatio] = useState(16 / 9) // the box takes the video's own shape (4:3, vertical…), same height
  const toast = useSetAtom(showToastAtom)
  const setSize = useSetAtom(clipSizeAtom)
  const max = useAtomValue(settingsAtom).videoQuality ?? 0
  const src = `zsa://video/${id}?max=${max}`
  const t = useT()

  useEffect(() => {
    const v = ref.current!
    let jumped = 0
    const sync = () => {
      const a = engine.current()
      if (a.paused) v.pause()
      else if (v.paused) v.play().catch(() => {})
      if (v.readyState < 1 || v.seeking) return
      const gap = engine.heardTime() - v.currentTime
      // Far off (a seek, a slow start): jump, at most every 2 s so a slow link can catch up. Close: a slightly
      // different speed closes the gap without a visible cut.
      if (Math.abs(gap) > 1 || (a.paused && Math.abs(gap) > 0.1)) {
        if (Date.now() - jumped < (a.paused ? 200 : 2000)) return
        jumped = Date.now()
        v.currentTime = engine.heardTime()
      } else {
        v.playbackRate = Math.max(0.5, Math.min(2.5, a.playbackRate * (Math.abs(gap) > 0.04 ? 1 + Math.max(-0.25, Math.min(0.25, gap)) : 1)))
      }
    }
    v.src = src
    const onSeek = () => {
      jumped = 0
      if (v.videoWidth > 0 && v.videoHeight > 0) {
        setSize(sizeName(v.videoWidth, v.videoHeight))
        setRatio(v.videoWidth / v.videoHeight)
      }
      sync()
    }
    const onAudioSeeked = () => { jumped = 0; sync() }
    const types = ['timeupdate', 'playing', 'pause', 'waiting'] as const
    for (const type of types) engine.events.addEventListener(type, sync)
    engine.events.addEventListener('seeked', onAudioSeeked)
    v.addEventListener('loadedmetadata', onSeek)
    sync()
    return () => {
      for (const type of types) engine.events.removeEventListener(type, sync)
      engine.events.removeEventListener('seeked', onAudioSeeked)
      v.removeEventListener('loadedmetadata', onSeek)
      // Dropping the source stops the download at once.
      v.removeAttribute('src')
      v.load()
      setSize(0)
    }
  }, [src, setSize])

  return (
    <video
      ref={ref}
      muted
      playsInline
      disablePictureInPicture
      onError={() => { if (ref.current?.getAttribute('src')) { toast(t('np.clipFailed')); hideClip() } }}
      style={{ aspectRatio: ratio, width: `min(92vw, calc((100vh - 19rem) * ${ratio}))` }}
      className="cover-in object-contain bg-black rounded-2xl shadow-2xl"
    />
  )
}
