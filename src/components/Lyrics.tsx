// ZS Lyrics view: synced lines (or plain text), the chosen translation under each line, and ZS AI for songs with none.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAtom, useAtomValue } from 'jotai'
import { Languages, ChevronDown, Check, Sparkles, LoaderCircle } from 'lucide-react'
import { currentTrackAtom, settingsAtom } from '../store/player'
import { events, current as currentEl } from '../audio/engine'
import { seek } from '../audio/controller'
import { transcribe, type AiStage } from '../audio/zsai'
import { useT } from '../i18n'
import type { LyricLine, LyricsResult } from '../types'

// Translation targets, each in its own language. Lingala and Bambara included for Congolese/Malian rap.
export const LYRIC_LANGS: [string, string][] = [
  ['fr', 'Français'], ['en', 'English'], ['es', 'Español'], ['de', 'Deutsch'], ['it', 'Italiano'], ['pt', 'Português'],
  ['ar', 'العربية'], ['tr', 'Türkçe'], ['nl', 'Nederlands'], ['pl', 'Polski'], ['ro', 'Română'], ['ru', 'Русский'],
  ['uk', 'Українська'], ['ja', '日本語'], ['ko', '한국어'], ['zh-CN', '中文'], ['hi', 'हिन्दी'], ['id', 'Bahasa Indonesia'],
  ['vi', 'Tiếng Việt'], ['sw', 'Kiswahili'], ['ln', 'Lingála'], ['bm', 'Bamanankan'], ['wo', 'Wolof'], ['sv', 'Svenska'],
]

/** "Traduction ▾": opens a scrollable list of languages (off at the top). */
export function TranslateMenu({ className = '' }: { className?: string }) {
  const [settings, setSettings] = useAtom(settingsAtom)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const t = useT()
  const lang = settings.lyricsLang ?? ''
  const label = LYRIC_LANGS.find(([c]) => c === lang)?.[1]

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  const pick = (code: string) => {
    setSettings((s) => ({ ...s, lyricsLang: code }))
    setOpen(false)
  }

  return (
    <div ref={ref} className={`relative ${className}`}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`chip h-8 inline-flex items-center gap-1.5 ${lang ? 'on' : ''}`}
      >
        <Languages className="w-3.5 h-3.5" />
        <span className="max-w-[7.5rem] truncate">{label ?? t('ly.translate')}</span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="listbox" className="ctx-menu absolute right-0 top-10 z-50 w-56 max-h-80 overflow-y-auto scrollbar-thin p-1.5 rounded-2xl pop-in">
          {[['', t('ly.off')] as [string, string], ...LYRIC_LANGS].map(([code, name]) => (
            <button
              key={code || 'off'}
              type="button"
              role="option"
              aria-selected={code === lang}
              onClick={() => pick(code)}
              className={`group w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-sm text-left hover:bg-white/[0.07] ${code === lang ? 'text-zs-accent-light' : 'text-zs-text'}`}
            >
              <span className="hl truncate">{name}</span>
              {code === lang && <Check className="w-4 h-4 flex-shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function SyncedLines({ lines, tr, big }: { lines: LyricLine[]; tr: string[] | null; big?: boolean }) {
  const [active, setActive] = useState(-1)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onTime = () => {
      const now = currentEl().currentTime + 0.25
      let i = lines.findIndex((l) => l.time > now) - 1
      if (i === -2) i = lines.length - 1
      setActive(i)
    }
    onTime()
    events.addEventListener('timeupdate', onTime)
    return () => events.removeEventListener('timeupdate', onTime)
  }, [lines])

  // Scroll only when the line leaves the middle band: one smooth scroll every few lines instead of every line (CPU).
  useEffect(() => {
    const line = box.current?.querySelector<HTMLElement>(`[data-line="${active}"]`)
    const pane = box.current?.parentElement
    if (!line || !pane) return
    const view = pane.getBoundingClientRect()
    const at = (line.getBoundingClientRect().top - view.top) / view.height
    if (at < 0.25 || at > 0.6) line.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [active])

  return (
    <div ref={box} className={`flex flex-col ${big ? 'gap-5' : 'gap-3.5'} py-[30vh]`}>
      {lines.map((l, i) => (
        <button
          key={`${l.time}-${i}`}
          type="button"
          data-line={i}
          onClick={() => seek(l.time)}
          className={`text-left font-semibold ${big ? 'text-[34px] leading-tight' : 'text-[19px] leading-snug'} ${
            i === active ? 'text-zs-accent-light' : i < active ? 'text-zs-text/40 hover:text-zs-text/70' : 'text-zs-text/60 hover:text-zs-text'
          }`}
        >
          {l.text || '♪'}
          {tr?.[i] && <span className={`block font-medium mt-1 ${big ? 'text-[20px]' : 'text-[14px]'} ${i === active ? 'text-zs-text/85' : 'text-zs-text/45'}`}>{tr[i]}</span>}
        </button>
      ))}
    </div>
  )
}

export function LyricsView({ big }: { big?: boolean }) {
  const track = useAtomValue(currentTrackAtom)
  const lang = useAtomValue(settingsAtom).lyricsLang ?? ''
  const [res, setRes] = useState<{ id: string; r: LyricsResult } | null>(null)
  const [ai, setAi] = useState<{ id: string; stage: AiStage | 'error'; pct?: number } | null>(null)
  const [tr, setTr] = useState<{ key: string; lines: string[] | null } | null>(null)
  const t = useT()

  // Real lyrics first; nothing anywhere -> ZS AI writes them (only while lyrics are on screen, once per song).
  useEffect(() => {
    if (!track) return
    let live = true
    setRes(null)
    setAi(null)
    window.zsound.getLyrics(track.id, { title: track.title, artist: track.artist, duration: track.duration })
      .then((r) => {
        if (!live) return
        setRes({ id: track.id, r })
        if (r.source) return
        setAi({ id: track.id, stage: 'listen' })
        transcribe(track.id, (stage, pct) => { if (live) setAi({ id: track.id, stage, pct }) })
          .then((lines) => {
            if (!live) return
            setAi(null)
            setRes({ id: track.id, r: { synced: lines.length ? lines : null, plain: null, source: lines.length ? 'zsai' : null } })
          })
          .catch(() => { if (live) setAi({ id: track.id, stage: 'error' }) })
      })
      .catch(() => { if (live) setRes({ id: track.id, r: { synced: null, plain: null, source: null } }) })
    return () => { live = false }
  }, [track?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const r = res?.id === track?.id ? res?.r : null
  const source = useMemo(() => (r?.synced ? r.synced.map((l) => l.text) : r?.plain ? r.plain.split('\n') : null), [r])
  const trKey = source && lang ? `${lang}:${track?.id}:${r?.source}` : ''

  useEffect(() => {
    if (!trKey || !source) return
    let live = true
    window.zsound.translateLyrics(source, lang).then((lines) => { if (live) setTr({ key: trKey, lines }) }).catch(() => {})
    return () => { live = false }
  }, [trKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const lines = tr?.key === trKey ? tr.lines : null

  if (!track) return <p className="text-sm text-zs-muted">{t('lyrics.idle')}</p>
  if (ai && ai.id === track.id && ai.stage !== 'error') {
    const msg = ai.stage === 'model' ? t('ly.aiModel', { n: ai.pct ?? 0 }) : ai.stage === 'listen' ? t('ly.aiListen') : t('ly.aiWrite')
    return (
      <div className="flex flex-col items-start gap-3 pt-2">
        <span className="zs-badge inline-flex items-center gap-1.5 text-xs font-semibold"><Sparkles className="w-3.5 h-3.5" />ZS AI</span>
        <p className="text-sm text-zs-text flex items-center gap-2"><LoaderCircle className="w-4 h-4 animate-spin text-zs-accent-light" />{msg}</p>
        <p className="text-xs text-zs-muted">{t('ly.aiNote')}</p>
      </div>
    )
  }
  if (!r) return <p className="text-sm text-zs-muted animate-pulse">{t('lyrics.loading')}</p>
  if (!r.synced && !r.plain) return <p className="text-sm text-zs-muted">{t(ai?.stage === 'error' ? 'ly.aiFail' : 'lyrics.none')}</p>

  const badge = r.source === 'zsai' && (
    <div className={`zs-badge inline-flex items-center gap-1.5 text-xs font-semibold ${big ? 'mt-[24vh] -mb-[26vh]' : 'mt-1 -mb-[28vh]'}`}>
      <Sparkles className="w-3.5 h-3.5" />{t('ly.aiResult')}
    </div>
  )
  if (r.synced) return <>{badge}<SyncedLines lines={r.synced} tr={lines} big={big} /></>
  return (
    <div className={`select-text fade-in ${big ? 'py-[20vh] space-y-3' : 'space-y-2'}`}>
      {r.plain!.split('\n').map((row, i) => (
        <p key={i} className={`text-zs-text ${big ? 'text-[24px] leading-snug' : 'text-[16px] leading-7'}`}>
          {row || ' '}
          {lines?.[i] && <span className={`block text-zs-text/45 ${big ? 'text-[17px]' : 'text-[13.5px]'}`}>{lines[i]}</span>}
        </p>
      ))}
    </div>
  )
}
