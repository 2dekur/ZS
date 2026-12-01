// ZS Lyrics view: synced lines (or plain text), the chosen translation under each line, and ZS AI for songs with none.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import { Languages, ChevronDown, Check, Sparkles, LoaderCircle, Mic } from 'lucide-react'
import { currentTrackAtom, settingsAtom, isPlayingAtom, karaokeAtom, showToastAtom } from '../store/player'
import { events, current as currentEl } from '../audio/engine'
import { seek } from '../audio/controller'
import { transcribe, collapseRepeats, type AiStage } from '../audio/zsai'
import { useT } from '../i18n'
import type { LyricLine, LyricsResult, Track } from '../types'
import { sized } from './ui'

// Translation targets, each in its own language. Lingala and Bambara included for Congolese/Malian rap.
export const LYRIC_LANGS: [string, string][] = [
  ['fr', 'Français'], ['en', 'English'], ['es', 'Español'], ['de', 'Deutsch'], ['it', 'Italiano'], ['pt', 'Português'],
  ['ar', 'العربية'], ['tr', 'Türkçe'], ['nl', 'Nederlands'], ['pl', 'Polski'], ['ro', 'Română'], ['ru', 'Русский'],
  ['uk', 'Українська'], ['ja', '日本語'], ['ko', '한국어'], ['zh-CN', '中文'], ['hi', 'हिन्दी'], ['id', 'Bahasa Indonesia'],
  ['vi', 'Tiếng Việt'], ['sw', 'Kiswahili'], ['ln', 'Lingála'], ['bm', 'Bamanankan'], ['wo', 'Wolof'], ['sv', 'Svenska'],
]

/** Karaoke: turns the voice down (what is mixed in the centre) to sing over the song. */
export function KaraokeButton() {
  const [on, setOn] = useAtom(karaokeAtom)
  const enabled = useAtomValue(settingsAtom).karaoke === true
  const t = useT()
  if (!enabled) return null
  // Icon only: the lyrics header also holds the title, Translation and close.
  return (
    <button type="button" aria-pressed={on} aria-label={t('kara.title')} title={`${t('kara.title')} : ${t('kara.desc')}`} onClick={() => setOn(!on)} className={`chip w-8 h-8 !p-0 shrink-0 inline-flex items-center justify-center ${on ? 'on' : ''}`}>
      <Mic className="w-3.5 h-3.5" />
    </button>
  )
}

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

// Karaoke: the words of the line being sung light up one by one. With ZS AI timings each word lights exactly
// when it is sung; otherwise the timing is spread over the line by length (lyrics only carry a start per line).
function KaraokeLine({ text, start, next, words }: { text: string; start: number; next?: number; words?: { t: number; w: string }[] }) {
  const [now, setNow] = useState(() => currentEl().currentTime)
  useEffect(() => {
    const on = () => setNow(currentEl().currentTime)
    events.addEventListener('timeupdate', on)
    return () => events.removeEventListener('timeupdate', on)
  }, [])
  if (words?.length) {
    return <>{words.map((x, i) => <span key={i} className={x.t <= now + 0.1 ? 'kara-on' : undefined}>{x.w}{i < words.length - 1 ? ' ' : ''}</span>)}</>
  }
  const end = Math.min(next ?? Infinity, start + Math.max(1.2, text.length * 0.075))
  const p = Math.min(1, Math.max(0, (now + 0.15 - start) / Math.max(0.5, end - start)))
  let at = 0
  return (
    <>
      {text.split(/(\s+)/).map((w, i) => {
        const lit = at / text.length < p
        at += w.length
        return <span key={i} className={lit ? 'kara-on' : undefined}>{w}</span>
      })}
    </>
  )
}

function SyncedLines({ lines, tr, big, onShare }: { lines: LyricLine[]; tr: string[] | null; big?: boolean; onShare: (text: string, translation?: string) => void }) {
  const [active, setActive] = useState(-1)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onTime = () => {
      // A small lead so the line is on screen as it starts, not after.
      const now = currentEl().currentTime + 0.15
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
          onContextMenu={(e) => { e.preventDefault(); onShare(l.text, tr?.[i]) }}
          className={`text-left font-semibold ${big ? 'text-[34px] leading-tight' : 'text-[19px] leading-snug'} ${
            i === active ? 'text-zs-text/55' : i < active ? 'text-zs-text/40 hover:text-zs-text/70' : 'text-zs-text/60 hover:text-zs-text'
          }`}
        >
          {i === active && l.text ? <KaraokeLine text={l.text} start={l.time} next={lines[i + 1]?.time} words={l.words} /> : l.text || '♪'}
          {tr?.[i] && <span className={`block font-medium mt-1 ${big ? 'text-[20px]' : 'text-[14px]'} ${i === active ? 'text-zs-text/85' : 'text-zs-text/45'}`}>{tr[i]}</span>}
        </button>
      ))}
    </div>
  )
}

// Languages ZS AI can be told to listen in (Whisper's): the translation list minus the ones Whisper doesn't know.
const AI_LANGS = LYRIC_LANGS.filter(([c]) => c !== 'bm' && c !== 'wo').map(([c, n]) => [c.split('-')[0], n] as const)

// The language a user picked for an artist's ZS AI lyrics is reused for that artist's other songs
// (Whisper often mistakes Dutch or German rap over a beat for another language).
const AI_LANG_KEY = 'zs.aiLang'
const mainArtist = (a: string) => a.split(',')[0].trim().toLowerCase()
function artistLang(artist: string): string | undefined {
  try { return JSON.parse(localStorage.getItem(AI_LANG_KEY) ?? '{}')[mainArtist(artist)] } catch { return undefined }
}
function rememberArtistLang(artist: string, lang: string) {
  try {
    const map = JSON.parse(localStorage.getItem(AI_LANG_KEY) ?? '{}')
    map[mainArtist(artist)] = lang
    localStorage.setItem(AI_LANG_KEY, JSON.stringify(map))
  } catch { /* storage full or blocked: just not remembered */ }
}

export function LyricsView({ big }: { big?: boolean }) {
  const track = useAtomValue(currentTrackAtom)
  const settings = useAtomValue(settingsAtom)
  const lang = settings.lyricsLang ?? ''
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const [res, setRes] = useState<{ id: string; r: LyricsResult } | null>(null)
  const [ai, setAi] = useState<{ id: string; stage: AiStage | 'error'; pct?: number } | null>(null)
  const [syncing, setSyncing] = useState<string | null>(null)
  const [tr, setTr] = useState<{ key: string; lines: string[] | null } | null>(null)
  const live = useRef(0)
  const t = useT()

  // ZS AI writes lyrics nobody has (only while lyrics are on screen, once per song; `language` when the user picks it).
  const write = (id: string, token: number, language?: string) => {
    setAi({ id, stage: 'listen' })
    transcribe(id, (stage, pct) => { if (live.current === token) setAi({ id, stage, pct }) }, { language })
      .then(({ lines, lang: l }) => {
        if (live.current !== token) return
        setAi(null)
        setRes({ id, r: { synced: lines.length ? lines : null, plain: null, source: lines.length ? 'zsai' : null, lang: l, ai: 'written' } })
      })
      .catch(() => { if (live.current === token) setAi({ id, stage: 'error' }) })
  }

  // Real lyrics first. Plain ones show at once, then ZS AI syncs them word by word in the background.
  useEffect(() => {
    if (!track) return
    const token = ++live.current
    setRes(null)
    setAi(null)
    setSyncing(null)
    window.zsound.getLyrics(track.id, { title: track.title, artist: track.artist, duration: track.duration })
      .then((r) => {
        if (live.current !== token) return
        // ZS AI lyrics saved by older versions may still hold Whisper loops: clean them on display.
        setRes({ id: track.id, r: r.ai === 'written' && r.synced ? { ...r, synced: r.synced.map((l) => ({ ...l, text: collapseRepeats(l.text) })) } : r })
      })
      .catch(() => { if (live.current === token) setRes({ id: track.id, r: { synced: null, plain: null, source: null } }) })
    return () => { live.current++ }
  }, [track?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // ZS AI only works while the song really plays: never on a paused song restored at launch. Once per song here.
  const playing = useAtomValue(isPlayingAtom)
  const started = useRef<string | null>(null)
  useEffect(() => {
    if (!playing || !track || res?.id !== track.id || started.current === track.id) return
    const r = res.r
    const token = live.current
    if (r.plain && !r.synced) {
      // Real lyrics: ZS AI syncs them word by word in the background, the plain text stays meanwhile.
      started.current = track.id
      setSyncing(track.id)
      transcribe(track.id, () => {}, { language: r.lang ?? undefined, text: r.plain })
        .then(({ lines, mode }) => {
          if (live.current !== token || mode !== 'aligned' || !lines.length) return
          setRes({ id: track.id, r: { ...r, synced: lines, plain: null, ai: 'aligned' } })
        })
        .catch(() => {}) // could not sync: the plain lyrics stay
        .finally(() => { if (live.current === token) setSyncing(null) })
    } else if (!r.source && settingsRef.current.zsAiAuto !== false) {
      // No lyrics anywhere: ZS AI writes them (turned off in Settings: the button below instead).
      started.current = track.id
      write(track.id, token, artistLang(track.artist))
    }
  }, [playing, res, track?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const r = res?.id === track?.id ? res?.r : null
  const source = useMemo(() => (r?.synced ? r.synced.map((l) => l.text) : r?.plain ? r.plain.split('\n') : null), [r])
  const trKey = source && lang ? `${lang}:${track?.id}:${r?.source}:${r?.ai ?? ''}` : ''

  useEffect(() => {
    if (!trKey || !source) return
    let on = true
    window.zsound.translateLyrics(source, lang).then((lines) => { if (on) setTr({ key: trKey, lines }) }).catch(() => {})
    return () => { on = false }
  }, [trKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const lines = tr?.key === trKey ? tr.lines : null

  const toast = useSetAtom(showToastAtom)
  // Right-click a line: a share image (cover, line, translation, Zsound) is copied, ready to paste anywhere.
  const share = (text: string, translation?: string) => {
    if (!track) return
    void shareLine(track, text, translation)
      .then((png) => window.zsound.copyImage(png))
      .then((ok) => { if (ok) toast(t('ly.shared')) })
  }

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
  if (!r.synced && !r.plain) {
    return (
      <div className="flex flex-col items-start gap-3 pt-1">
        <p className="text-sm text-zs-muted">{t(ai?.stage === 'error' ? 'ly.aiFail' : 'lyrics.none')}</p>
        <button type="button" onClick={() => write(track.id, ++live.current, artistLang(track.artist))} className="btn-primary h-9 px-4 gap-1.5 text-sm">
          <Sparkles className="w-4 h-4" />{t('ly.aiOffer')}
        </button>
        <p className="text-xs text-zs-muted">{t('ly.aiOfferNote')}</p>
      </div>
    )
  }

  const badge = r.ai && (
    <div className={`zs-badge flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs font-semibold ${big ? 'mt-[24vh] -mb-[26vh]' : 'mt-1 -mb-[28vh]'}`}>
      <Sparkles className="w-3.5 h-3.5" />{t(r.ai === 'aligned' ? 'ly.aiSynced' : 'ly.aiResult')}
      {r.ai === 'written' && (
        <label className="inline-flex items-center gap-1.5 font-medium text-zs-muted">
          · {t('ly.aiLang')}
          <select
            value={r.lang ?? ''}
            onChange={(e) => { rememberArtistLang(track.artist, e.target.value); write(track.id, ++live.current, e.target.value) }}
            className="bg-transparent text-zs-accent-light outline-none cursor-pointer"
          >
            {!r.lang && <option value="">?</option>}
            {AI_LANGS.map(([c, n]) => <option key={c} value={c} className="bg-[#0b1020] text-zs-text">{n}</option>)}
          </select>
        </label>
      )}
    </div>
  )
  if (r.synced) return <>{badge}<SyncedLines lines={r.synced} tr={lines} big={big} onShare={share} /></>
  return (
    <div className={`select-text fade-in ${big ? 'py-[20vh] space-y-3' : 'space-y-2'}`}>
      {syncing === track.id && (
        <p className="zs-badge inline-flex items-center gap-1.5 text-xs font-semibold"><LoaderCircle className="w-3.5 h-3.5 animate-spin" />{t('ly.aiSyncing')}</p>
      )}
      {r.plain!.split('\n').map((row, i) => (
        <p key={i} onContextMenu={(e) => { e.preventDefault(); if (row.trim()) share(row, lines?.[i]) }} className={`text-zs-text ${big ? 'text-[24px] leading-snug' : 'text-[16px] leading-7'}`}>
          {row || ' '}
          {lines?.[i] && <span className={`block text-zs-text/45 ${big ? 'text-[17px]' : 'text-[13.5px]'}`}>{lines[i]}</span>}
        </p>
      ))}
    </div>
  )
}

/** Share image 1080×1350: blurred cover backdrop, cover + title, the line (and its translation), Zsound at the bottom. */
async function shareLine(track: Track, text: string, translation?: string): Promise<string> {
  // A Google cover comes through the main process (data URL) so the canvas can still be exported.
  const src = track.thumbnail.startsWith('zsa:') ? track.thumbnail : await window.zsound.coverData(sized(track.thumbnail, 800) ?? track.thumbnail)
  const img = new Image()
  img.crossOrigin = 'anonymous'
  if (src) {
    img.src = src
    await img.decode().catch(() => {})
  }
  const W = 1080
  const H = 1350
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  g.fillStyle = '#05070d'
  g.fillRect(0, 0, W, H)
  const hasCover = img.complete && img.naturalWidth > 0
  if (hasCover) {
    g.filter = 'blur(70px) saturate(1.4)'
    g.drawImage(img, -250, -250, W + 500, H + 500)
    g.filter = 'none'
  }
  g.fillStyle = 'rgba(5, 7, 13, 0.55)'
  g.fillRect(0, 0, W, H)
  const font = (size: number, weight: number) => `${weight} ${size}px "Inter Variable", "Segoe UI", sans-serif`
  const fit = (s: string, max: number) => {
    let out = s
    while (g.measureText(out).width > max && out.length > 1) out = out.slice(0, -2) + '…'
    return out
  }
  // Header: cover + title + artist.
  if (hasCover) {
    g.save()
    g.beginPath()
    g.roundRect(90, 100, 200, 200, 28)
    g.clip()
    g.drawImage(img, 90, 100, 200, 200)
    g.restore()
  }
  const x = hasCover ? 330 : 90
  g.fillStyle = '#ffffff'
  g.font = font(48, 700)
  g.fillText(fit(track.title, W - x - 90), x, 190)
  g.fillStyle = 'rgba(227, 233, 246, 0.7)'
  g.font = font(36, 500)
  g.fillText(fit(track.artist, W - x - 90), x, 245)
  // The line, wrapped.
  const wrap = (s: string, max: number) => {
    const rows: string[] = []
    let row = ''
    for (const w of s.split(/\s+/)) {
      const next = row ? `${row} ${w}` : w
      if (g.measureText(next).width > max && row) { rows.push(row); row = w } else row = next
    }
    if (row) rows.push(row)
    return rows
  }
  g.font = font(80, 800)
  g.fillStyle = '#ffffff'
  const rows = wrap(text, W - 180).slice(0, 6)
  let y = 520
  for (const r of rows) { g.fillText(r, 90, y); y += 96 }
  if (translation) {
    g.font = font(44, 500)
    g.fillStyle = 'rgba(159, 196, 255, 0.95)'
    y += 20
    for (const r of wrap(translation, W - 180).slice(0, 4)) { g.fillText(r, 90, y); y += 58 }
  }
  // Footer: the Z of the icon + Zsound.
  g.save()
  g.translate(90, H - 150)
  g.scale(56 / 520, 56 / 520)
  g.translate(-252, -252)
  g.strokeStyle = '#9cc4ff'
  g.lineWidth = 116
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.beginPath()
  g.moveTo(318, 318)
  g.lineTo(706, 318)
  g.lineTo(318, 706)
  g.lineTo(706, 706)
  g.stroke()
  g.restore()
  g.font = font(44, 800)
  g.fillStyle = '#ffffff'
  g.fillText('Zsound', 165, H - 106)
  return c.toDataURL('image/png')
}
