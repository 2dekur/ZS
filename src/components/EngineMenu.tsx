// Full-screen player: what ZS Engine is really playing, and the quality of the sound and of the picture.
import { useEffect, useRef, useState } from 'react'
import { useAtom, useAtomValue } from 'jotai'
import { Settings2 } from 'lucide-react'
import { clipAtom, clipSizeAtom, settingsAtom, streamMetaAtom } from '../store/player'
import { QualityLabel } from './Player'
import { fileSpec } from './ui'
import { useT } from '../i18n'

const SOUND = ['auto', 'zs', 'high', 'normal', 'low'] as const
const PICTURE = [0, 1080, 720, 480, 360] // 0 = Auto

export default function EngineMenu() {
  const [open, setOpen] = useState(false)
  const [settings, setSettings] = useAtom(settingsAtom)
  const meta = useAtomValue(streamMetaAtom)
  const clip = useAtomValue(clipAtom)
  const size = useAtomValue(clipSizeAtom)
  const ref = useRef<HTMLDivElement>(null)
  const t = useT()

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  const picture = settings.videoQuality ?? 0
  const row = (key: string | number, label: string, on: boolean, pick: () => void) => (
    <button key={key} type="button" aria-pressed={on} onClick={pick} className={`chip ${on ? 'on' : ''}`}>{label}</button>
  )
  return (
    <div ref={ref} className="relative min-w-0">
      <button
        type="button"
        title={t('eng.title')}
        aria-label={t('eng.title')}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`chip !px-2.5 h-9 max-w-full inline-flex items-center gap-2 ${open ? 'on' : ''}`}
      >
        <Settings2 className="w-4 h-4 shrink-0" />
        <span className="truncate">{clip && size ? <span className="text-[11px] font-medium text-zs-accent-light">{size}p</span> : <QualityLabel />}</span>
      </button>
      {open && (
        <div className="ctx-menu absolute bottom-12 left-0 w-[26rem] p-4 rounded-2xl pop-in z-50">
          <div className="text-sm font-semibold">{meta?.engine === 'zs' ? 'ZS Engine' : t('eng.title')}</div>
          {meta && (
            <div className="mt-1 text-xs text-zs-muted tabular-nums">
              {meta.engine === 'local' ? fileSpec(meta) : `${meta.codec} ${meta.kbps} kbps${meta.sampleRate ? ` · ${meta.sampleRate / 1000} kHz` : ''}`}
              {clip && size ? ` · ${size}p` : ''}
            </div>
          )}
          {meta?.engine !== 'local' && (
            <>
              <div className="mt-4 mb-2 text-xs font-semibold text-zs-muted">{t('set.quality')}</div>
              <div className="flex flex-wrap gap-1.5">
                {SOUND.map((q) => row(q, t(`q.${q}`), settings.quality === q, () => setSettings((s) => ({ ...s, quality: q }))))}
              </div>
            </>
          )}
          {clip && (
            <>
              <div className="mt-4 mb-2 text-xs font-semibold text-zs-muted">{t('eng.picture')}</div>
              <div className="flex flex-wrap gap-1.5">
                {PICTURE.map((p) => row(p, p ? `${p}p` : t('q.auto'), picture === p, () => setSettings((s) => ({ ...s, videoQuality: p }))))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
