// ZS Lyrics view: synced lines (or plain text), the chosen translation under each line, and ZS AI for songs with none.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import { Languages, ChevronDown, Check, Sparkles, LoaderCircle, Mic, Minus, Plus } from 'lucide-react'
import { currentTrackAtom, settingsAtom, isPlayingAtom, karaokeAtom, showToastAtom } from '../store/player'
import { events, current as currentEl, heardTime } from '../audio/engine'
import { lineAt, litCount, LINE_LEAD } from '../audio/lyricsync'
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
// The clock lyrics follow: what is heard now (engine.heardTime), read every frame while the song plays and once on
// pause or seek. `on` should only set state when its result changes, so a frame with nothing new renders nothing.
function useHeardClock(on: (t: number) => void, deps: unknown[]) {
  const cb = useRef(on)
  cb.current = on
  useEffect(() => {
    let raf = 0
    const tick = () => {
      cb.current(heardTime())
      raf = currentEl().paused ? 0 : requestAnimationFrame(tick)
    }
    const kick = () => { cancelAnimationFrame(raf); tick() }
    kick()
    // 'timeupdate' also comes after a seek and when a paused song is moved; 'playing' restarts the frame loop.
    for (const ev of ['playing', 'pause', 'timeupdate']) events.addEventListener(ev, kick)
    return () => {
      cancelAnimationFrame(raf)
      for (const ev of ['playing', 'pause', 'timeupdate']) events.removeEventListener(ev, kick)
    }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
}

function KaraokeLine({ text, start, next, words, shift = 0 }: { text: string; start: number; next?: number; words?: { t: number; w: string }[]; shift?: number }) {
  const parts = useMemo(() => text.split(/(\s+)/), [text])
  const [lit, setLit] = useState(0)
  useHeardClock((t) => setLit(litCount(parts, t - shift, start - shift, next === undefined ? undefined : next - shift, words)), [parts, start, next, words, shift])
  if (words?.length) {
    return <>{words.map((x, i) => <span key={i} className={i < lit ? 'kara-on' : undefined}>{x.w}{i < words.length - 1 ? ' ' : ''}</span>)}</>
  }
  return <>{parts.map((w, i) => <span key={i} className={i < lit ? 'kara-on' : undefined}>{w}</span>)}</>
}

function SyncedLines({ lines, tr, big, scale, shift, onShare }: { lines: LyricLine[]; tr: string[] | null; big?: boolean; scale: number; shift: number; onShare: (text: string, translation?: string) => void }) {
  const [active, setActive] = useState(-1)
  const box = useRef<HTMLDivElement>(null)

  // `shift`: the user's timing fix for this song (seconds added to every line).
  useHeardClock((t) => setActive(lineAt(lines, t + LINE_LEAD - shift)), [lines, shift])

  // The sung line stays at a third of the height, one smooth move per line. The scroller is found by what scrolls,
  // not by position in the tree (a wrapper once made the lyrics stop following). Reading back pauses it 3 s.
  const userUntil = useRef(0)
  const scroller = useRef<HTMLElement | null>(null)
  const pause = useRef(() => { userUntil.current = performance.now() + 3000 })
  // Looked for on each new line until found: on the first render the pane may not scroll yet (found once, it could be
  // missed for good and the lyrics stopped following).
  const findPane = () => {
    if (scroller.current?.isConnected) return scroller.current
    let el = box.current?.parentElement ?? null
    while (el && !(el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement
    if (el) {
      el.addEventListener('wheel', pause.current, { passive: true })
      el.addEventListener('touchmove', pause.current, { passive: true })
      scroller.current = el
    }
    return el
  }
  useEffect(() => () => {
    scroller.current?.removeEventListener('wheel', pause.current)
    scroller.current?.removeEventListener('touchmove', pause.current)
  }, [])
  useEffect(() => {
    const pane = findPane()
    const line = box.current?.querySelector<HTMLElement>(`[data-line="${Math.max(0, active)}"]`)
    if (!pane || !line || performance.now() < userUntil.current) return
    const top = line.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop
    pane.scrollTo({ top: Math.max(0, top - pane.clientHeight * 0.33), behavior: 'smooth' })
  }, [active])

  return (
    <div ref={box} className={`flex flex-col ${big ? 'gap-5' : 'gap-3.5'} py-[30vh]`}>
      {lines.map((l, i) => (
        <button
          key={`${l.time}-${i}`}
          type="button"
          data-line={i}
          onClick={() => seek(Math.max(0, l.time + shift))}
          onContextMenu={(e) => { e.preventDefault(); onShare(l.text, tr?.[i]) }}
          style={{ fontSize: (big ? 34 : 19) * scale }}
          className={`text-left font-semibold ${big ? 'leading-tight' : 'leading-snug'} ${
            i === active ? 'text-zs-text/55' : i < active ? 'text-zs-text/40 hover:text-zs-text/70' : 'text-zs-text/60 hover:text-zs-text'
          }`}
        >
          {i === active && l.text ? <KaraokeLine text={l.text} start={l.time + shift} next={lines[i + 1] && lines[i + 1].time + shift} words={l.words} shift={shift} /> : l.text || '♪'}
          {tr?.[i] && <span style={{ fontSize: (big ? 20 : 14) * scale }} className={`block font-medium mt-1 ${i === active ? 'text-zs-text/85' : 'text-zs-text/45'}`}>{tr[i]}</span>}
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

// Timing fix per song ("the lyrics are 0.5 s early"): seconds added to every line, kept for the last 500 songs.
const SHIFT_KEY = 'zs.lyShift'
function readShift(id: string): number {
  try { return Number(JSON.parse(localStorage.getItem(SHIFT_KEY) ?? '{}')[id]) || 0 } catch { return 0 }
}
function saveShift(id: string, v: number) {
  try {
    const map = JSON.parse(localStorage.getItem(SHIFT_KEY) ?? '{}')
    delete map[id]
    if (v) map[id] = v
    const keys = Object.keys(map)
    for (const k of keys.slice(0, Math.max(0, keys.length - 500))) delete map[k]
    localStorage.setItem(SHIFT_KEY, JSON.stringify(map))
  } catch { /* storage blocked: the fix lasts this session only */ }
}

const SCALES = [0.85, 1, 1.15, 1.3, 1.5]

/** Text size and timing fix, shown at the bottom of the lyrics while the pointer is over them. */
function LyricsTools({ big, shift, onShift }: { big?: boolean; shift: number | null; onShift: (v: number) => void }) {
  const [settings, setSettings] = useAtom(settingsAtom)
  const t = useT()
  const at = SCALES.indexOf(settings.lyricsScale ?? 1)
  const size = (d: number) => setSettings((s) => ({ ...s, lyricsScale: SCALES[Math.min(SCALES.length - 1, Math.max(0, (at < 0 ? 1 : at) + d))] }))
  const btn = 'w-8 h-8 rounded-full inline-flex items-center justify-center text-zs-muted hover:text-zs-accent-light hover:bg-white/[0.07] disabled:opacity-30'
  return (
    <div className={`sticky ${big ? 'bottom-6' : 'bottom-1'} flex justify-end pointer-events-none`}>
      <div className="lg pointer-events-auto flex items-center gap-0.5 px-1 h-10 rounded-full opacity-0 group-hover/ly:opacity-100 focus-within:opacity-100 transition-opacity">
        <button type="button" className={btn} title={t('ly.smaller')} aria-label={t('ly.smaller')} disabled={at === 0} onClick={() => size(-1)}><span className="text-[11px] font-semibold">A</span></button>
        <button type="button" className={btn} title={t('ly.bigger')} aria-label={t('ly.bigger')} disabled={at === SCALES.length - 1} onClick={() => size(1)}><span className="text-[16px] font-semibold">A</span></button>
        {shift !== null && (
          <>
            <span className="w-px h-4 bg-white/10 mx-1" />
            <button type="button" className={btn} title={t('ly.earlier')} aria-label={t('ly.earlier')} onClick={() => onShift(shift - 0.25)}><Minus className="w-3.5 h-3.5" /></button>
            <button type="button" title={t('ly.shiftReset')} onClick={() => onShift(0)} className={`min-w-[3.25rem] text-xs tabular-nums ${shift ? 'text-zs-accent-light' : 'text-zs-muted'}`}>
              {`${shift > 0 ? '+' : shift < 0 ? '−' : ''}${Math.abs(shift).toLocaleString(undefined, { minimumFractionDigits: 2 })} s`}
            </button>
            <button type="button" className={btn} title={t('ly.later')} aria-label={t('ly.later')} onClick={() => onShift(shift + 0.25)}><Plus className="w-3.5 h-3.5" /></button>
          </>
        )}
      </div>
    </div>
  )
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
    // ZS AI turned off in Settings: no syncing, no writing, nothing loaded.
    if (settingsRef.current.zsAi === false) return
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

  const scale = settings.lyricsScale ?? 1
  const [shift, setShift] = useState({ id: '', v: 0 })
  const shiftNow = shift.id === track?.id ? shift.v : track ? readShift(track.id) : 0
  const moveShift = (v: number) => {
    if (!track) return
    const n = Math.round(Math.max(-10, Math.min(10, v)) * 100) / 100
    saveShift(track.id, n)
    setShift({ id: track.id, v: n })
  }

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
        {settings.zsAi !== false && (
          <>
            <button type="button" onClick={() => write(track.id, ++live.current, artistLang(track.artist))} className="btn-primary h-9 px-4 gap-1.5 text-sm">
              <Sparkles className="w-4 h-4" />{t('ly.aiOffer')}
            </button>
            <p className="text-xs text-zs-muted">{t('ly.aiOfferNote')}</p>
          </>
        )}
      </div>
    )
  }

  const badge = r.ai && (
    <div className={`zs-badge flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs font-semibold ${big ? 'mt-[24vh] -mb-[26vh]' : 'mt-1 -mb-[28vh]'}`}>
      <Sparkles className="w-3.5 h-3.5" />{t(r.ai === 'aligned' ? 'ly.aiSynced' : 'ly.aiResult')}
      {r.ai === 'written' && settings.zsAi !== false && (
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
  if (r.synced) {
    return (
      <div className="group/ly">
        {badge}
        <SyncedLines lines={r.synced} tr={lines} big={big} scale={scale} shift={shiftNow} onShare={share} />
        <LyricsTools big={big} shift={shiftNow} onShift={moveShift} />
      </div>
    )
  }
  return (
    <div className="group/ly">
    <div className={`select-text fade-in ${big ? 'py-[20vh] space-y-3' : 'space-y-2'}`}>
      {syncing === track.id && (
        <p className="zs-badge inline-flex items-center gap-1.5 text-xs font-semibold"><LoaderCircle className="w-3.5 h-3.5 animate-spin" />{t('ly.aiSyncing')}</p>
      )}
      {r.plain!.split('\n').map((row, i) => (
        <p key={i} onContextMenu={(e) => { e.preventDefault(); if (row.trim()) share(row, lines?.[i]) }} style={{ fontSize: (big ? 24 : 16) * scale }} className={`text-zs-text ${big ? 'leading-snug' : 'leading-[1.75]'}`}>
          {row || ' '}
          {lines?.[i] && <span style={{ fontSize: (big ? 17 : 13.5) * scale }} className="block text-zs-text/45">{lines[i]}</span>}
        </p>
      ))}
    </div>
    <LyricsTools big={big} shift={null} onShift={moveShift} />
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
