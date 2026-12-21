import { useEffect, useState } from 'react'
import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai'
import { Check, Sparkles, RotateCw, Download, LoaderCircle, Upload, Search, Copy } from 'lucide-react'
import {
  settingsAtom, streamMetaAtom, EQ_BANDS, EQ_PRESETS, appInfoAtom, updateStateAtom,
  likedAtom, playlistsAtom, followedAtom, playsAtom, showToastAtom, karaokeAtom,
} from '../store/player'
import { toBackup, mergeBackup } from '../store/backup'
import { ACTIONS, keysOf, comboOf, assign, pretty, type Action } from '../audio/keys'
import { Toggle, fileSpec, isHiRes } from './ui'
import { stopAi } from '../audio/zsai'
import { useT, langAtom, LANGS, type Key } from '../i18n'
import { xmasOn, themeOf } from '../theme'
import type { Quality, Theme } from '../types'

const QUALITIES: Quality[] = ['low', 'normal', 'high', 'zs']
// Each theme with the page and player colours of its little preview (same as in global.css).
const THEMES: { id: Theme; page: string; bar: string }[] = [
  { id: 'oled', page: '#000', bar: '#141416' },
  { id: 'glass', page: 'radial-gradient(120% 160% at 10% -20%, #1b3a94, #060b1c 70%)', bar: 'rgb(255 255 255 / 0.14)' },
  { id: 'basic', page: '#121317', bar: '#23252c' },
]

function Section({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section className="panel p-5">
      <h2 className="text-base font-semibold text-zs-text">{title}</h2>
      {desc && <p className="text-xs text-zs-muted mt-1 mb-4">{desc}</p>}
      {!desc && <div className="h-2" />}
      {children}
    </section>
  )
}

function Line({ label, desc, children }: { label: string; desc: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6 py-2">
      <div>
        <div className="text-sm text-zs-text">{label}</div>
        <div className="text-xs text-zs-muted mt-0.5 leading-relaxed">{desc}</div>
      </div>
      <div className="pt-0.5">{children}</div>
    </div>
  )
}

// ZS Sound: search your headphones in AutoEQ's measurements, apply their correction curve.
function Headphones() {
  const [s, setS] = useAtom(settingsAtom)
  const [q, setQ] = useState('')
  const [results, setResults] = useState<{ name: string; path: string; source: string }[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useSetAtom(showToastAtom)
  const t = useT()

  useEffect(() => {
    if (!q.trim()) return setResults(null)
    let live = true
    const timer = setTimeout(() => {
      window.zsound.searchHeadphones(q).then((r) => { if (live) setResults(r) })
    }, 200)
    return () => { live = false; clearTimeout(timer) }
  }, [q])

  const pick = async (path: string) => {
    setBusy(path)
    const hp = await window.zsound.headphoneProfile(path)
    setBusy(null)
    if (!hp) return toast(t('hp.fail'))
    setS((prev) => ({ ...prev, headphone: hp }))
    setQ('')
    toast(t('hp.applied', { n: hp.name }))
  }

  return (
    <div className="space-y-3">
      {s.headphone && (
        <div className="flex items-center justify-between gap-4 rounded-2xl px-4 py-3" style={{ background: 'var(--glass-blue)' }}>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-zs-text truncate">{s.headphone.name}</div>
            <div className="text-xs text-zs-muted">{t('hp.by', { s: s.headphone.source, n: s.headphone.filters.length })}</div>
          </div>
          <button type="button" onClick={() => setS((prev) => ({ ...prev, headphone: null }))} className="chip h-8 flex-shrink-0">{t('hp.remove')}</button>
        </div>
      )}
      <div className="search-box flex items-center gap-2 px-4 h-10 rounded-full">
        <Search className="w-4 h-4 text-zs-muted" />
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('hp.placeholder')}
          spellCheck={false}
          className="flex-1 bg-transparent outline-none text-sm text-zs-text placeholder:text-zs-muted"
        />
      </div>
      {results && (
        <div className="max-h-64 overflow-y-auto scrollbar-thin space-y-0.5">
          {results.length === 0 && <p className="text-xs text-zs-muted px-1">{t('hp.none')}</p>}
          {results.map((r) => (
            <button key={r.path} type="button" onClick={() => pick(r.path)} className="group w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left hover:bg-white/[0.06]">
              <span className="text-sm text-zs-text truncate hl">{r.name}</span>
              {busy === r.path ? <LoaderCircle className="w-4 h-4 animate-spin text-zs-accent-light" /> : <span className="text-[11px] text-zs-muted flex-shrink-0">{r.source}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Phone remote: toggle, then scan the QR code with the phone (same Wi-Fi).
function Remote() {
  const [s, setS] = useAtom(settingsAtom)
  const [url, setUrl] = useState<string | null>(null)
  const [qr, setQr] = useState('')
  const [failed, setFailed] = useState(false)
  const t = useT()

  useEffect(() => {
    if (!s.remote) { setUrl(null); setQr(''); return }
    let live = true
    window.zsound.setRemote(true).then(async (u) => {
      if (!live) return
      setFailed(!u)
      setUrl(u)
      if (u) {
        const QR = await import('qrcode')
        const svg = await QR.toString(u, { type: 'svg', margin: 1, color: { dark: '#05070d', light: '#ffffff' } })
        if (live) setQr(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`)
      }
    })
    return () => { live = false }
  }, [s.remote])

  const toggle = (on: boolean) => {
    setS((prev) => ({ ...prev, remote: on }))
    if (!on) void window.zsound.setRemote(false)
  }

  return (
    <>
      <Line label={t('rc.enable')} desc={t('rc.enableDesc')}>
        <Toggle label={t('rc.enable')} on={!!s.remote} onChange={toggle} />
      </Line>
      {s.remote && failed && <p className="text-xs text-zs-muted py-2">{t('rc.noLan')}</p>}
      {s.remote && url && (
        <div className="flex items-center gap-5 pt-3">
          {qr ? <img src={qr} alt={t('rc.qr')} className="w-36 h-36 rounded-2xl bg-white p-2 flex-shrink-0" /> : <div className="w-36 h-36 rounded-2xl skeleton flex-shrink-0" />}
          <div className="min-w-0 space-y-2">
            <p className="text-sm text-zs-text">{t('rc.scan')}</p>
            <p className="text-xs text-zs-muted">{t('rc.firewall')}</p>
          </div>
        </div>
      )}
    </>
  )
}

// Listen together: friends on the same Wi-Fi open the link (or scan the QR code) and hear what plays here, in sync.
// A new link each time it is turned on; it stops with Zsound.
function Together() {
  const [url, setUrl] = useState<string | null>(null)
  const [on, setOn] = useState(false)
  const [failed, setFailed] = useState(false)
  const [qr, setQr] = useState('')
  const [count, setCount] = useState(0)
  const toast = useSetAtom(showToastAtom)
  const t = useT()

  useEffect(() => { void window.zsound.togetherInfo().then((i) => { setOn(!!i.url); setUrl(i.url) }) }, [])
  useEffect(() => {
    if (!url) { setQr(''); return }
    let live = true
    void import('qrcode').then((QR) => QR.toString(url, { type: 'svg', margin: 1, color: { dark: '#05070d', light: '#ffffff' } }))
      .then((svg) => { if (live) setQr(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`) })
    const id = setInterval(() => { void window.zsound.togetherInfo().then((i) => { if (live) setCount(i.listeners) }) }, 3000)
    return () => { live = false; clearInterval(id) }
  }, [url])

  const toggle = async (v: boolean) => {
    setOn(v)
    const u = await window.zsound.setTogether(v)
    setUrl(u)
    setFailed(v && !u)
  }

  return (
    <>
      <Line label={t('tg.title')} desc={t('tg.desc')}>
        <Toggle label={t('tg.title')} on={on} onChange={(v) => void toggle(v)} />
      </Line>
      {on && failed && <p className="text-xs text-zs-muted py-2">{t('rc.noLan')}</p>}
      {on && url && (
        <div className="flex items-center gap-5 pt-3">
          {qr ? <img src={qr} alt={t('rc.qr')} className="w-36 h-36 rounded-2xl bg-white p-2 flex-shrink-0" /> : <div className="w-36 h-36 rounded-2xl skeleton flex-shrink-0" />}
          <div className="min-w-0 space-y-2">
            <p className="text-sm text-zs-text">{t('tg.scan')}</p>
            <button type="button" onClick={() => { void navigator.clipboard.writeText(url).then(() => toast(t('tg.copied'))) }} className="chip h-8 px-3 text-xs inline-flex items-center gap-1.5">
              <Copy className="w-3.5 h-3.5" />{t('tg.copy')}
            </button>
            <p className="text-xs text-zs-accent-light">{t('tg.count', { n: count })}</p>
            <p className="text-xs text-zs-muted">{t('rc.firewall')}</p>
          </div>
        </div>
      )}
    </>
  )
}

// Keyboard shortcuts: click one, press the new key (Esc cancels). A key taken by another action moves here.
function Shortcuts() {
  const [s, setS] = useAtom(settingsAtom)
  const [editing, setEditing] = useState<Action | null>(null)
  const t = useT()
  const keys = keysOf(s.shortcuts)

  useEffect(() => {
    if (!editing) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return setEditing(null)
      const combo = comboOf(e)
      if (!combo) return
      setS((prev) => ({ ...prev, shortcuts: assign(prev.shortcuts, editing, combo) }))
      setEditing(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [editing, setS])

  return (
    <div className="space-y-1">
      {ACTIONS.map((a) => (
        <div key={a} className="flex items-center justify-between gap-4 py-1 text-sm">
          <span className="text-zs-muted">{t(`sc.${a}` as Key)}</span>
          <button type="button" onClick={() => setEditing(editing === a ? null : a)} className={`chip h-8 min-w-[7rem] font-mono text-xs ${editing === a ? 'on' : ''}`}>
            {editing === a ? t('sc.press') : pretty(keys[a])}
          </button>
        </div>
      ))}
      {s.shortcuts && <button type="button" onClick={() => setS((prev) => ({ ...prev, shortcuts: undefined }))} className="text-xs text-zs-muted hover:text-zs-accent-light pt-2">{t('sc.reset')}</button>}
    </div>
  )
}

function Updates() {
  const info = useAtomValue(appInfoAtom)
  const state = useAtomValue(updateStateAtom)
  const t = useT()
  if (!info) return null
  if (!info.packaged) return <p className="text-xs text-zs-muted">{t('upd.devOnly')}</p>
  const s = state.status
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="text-sm text-zs-text">
        {t('upd.current', { v: info.version })}
        <div className="text-xs text-zs-muted mt-0.5">
          {s === 'checking' && t('upd.checking')}
          {s === 'latest' && t('upd.latest')}
          {s === 'available' && t('upd.available', { v: state.version })}
          {s === 'downloading' && t('upd.downloading', { p: state.percent })}
          {s === 'error' && t('upd.error', { e: state.message })}
        </div>
      </div>
      {s === 'available' ? (
        <button type="button" onClick={() => window.zsound.downloadUpdate()} className="btn-primary px-4 h-9 gap-2 text-sm">
          <Download className="w-4 h-4" />{t('upd.download')}
        </button>
      ) : s === 'ready' ? (
        <button type="button" onClick={() => window.zsound.installUpdate()} className="btn-primary px-4 h-9 gap-2 text-sm">
          <RotateCw className="w-4 h-4" />{t('upd.restart')}
        </button>
      ) : (
        <button type="button" disabled={s === 'checking' || s === 'downloading'} onClick={() => window.zsound.checkUpdate()} className="chip h-9 px-4 text-sm flex items-center gap-2 disabled:opacity-50">
          {(s === 'checking' || s === 'downloading') && <LoaderCircle className="w-4 h-4 animate-spin" />}
          {t('upd.check')}
        </button>
      )}
    </div>
  )
}

function Backup() {
  const store = useStore()
  const toast = useSetAtom(showToastAtom)
  const t = useT()
  const current = () => ({
    liked: store.get(likedAtom), playlists: store.get(playlistsAtom), followed: store.get(followedAtom),
    plays: store.get(playsAtom), settings: store.get(settingsAtom),
  })

  const save = async () => { if (await window.zsound.saveBackup(toBackup(current()))) toast(t('bk.saved')) }
  const restore = async () => {
    const raw = await window.zsound.openBackup()
    if (!raw) return
    try {
      const { lib, added } = mergeBackup(current(), raw)
      store.set(likedAtom, lib.liked)
      store.set(playlistsAtom, lib.playlists)
      store.set(followedAtom, lib.followed)
      store.set(playsAtom, lib.plays)
      store.set(settingsAtom, lib.settings)
      toast(t('bk.restored', { n: added }))
    } catch {
      toast(t('bk.invalid'))
    }
  }

  return (
    <div className="flex gap-2">
      <button type="button" onClick={save} className="btn-primary h-9 px-4 gap-2 text-sm"><Download className="w-4 h-4" />{t('bk.export')}</button>
      <button type="button" onClick={restore} className="chip h-9 px-4 gap-2 text-sm inline-flex items-center"><Upload className="w-4 h-4" />{t('bk.import')}</button>
    </div>
  )
}

export default function SettingsView() {
  const [s, setS] = useAtom(settingsAtom)
  const [lang, setLang] = useAtom(langAtom)
  const meta = useAtomValue(streamMetaAtom)
  const [info, setInfo] = useAtom(appInfoAtom)
  const [discord, setDiscord] = useState(false)
  useEffect(() => { window.zsound.discordAvailable().then(setDiscord) }, [])
  const [startup, setStartup] = useState(false)
  useEffect(() => { window.zsound.startup().then(setStartup) }, [])
  const t = useT()
  const patch = (p: Partial<typeof s>) => setS((prev) => ({ ...prev, ...p }))
  const setKaraoke = useSetAtom(karaokeAtom)
  const preset = (Object.keys(EQ_PRESETS) as (keyof typeof EQ_PRESETS)[]).find((k) => EQ_PRESETS[k].every((v, i) => v === s.eq[i]))
  const hwPending = info && info.hardwareAcceleration !== info.hardwareAccelerationPref

  const setHw = async (on: boolean) => {
    await window.zsound.setHardwareAcceleration(on)
    if (info) setInfo({ ...info, hardwareAccelerationPref: on })
  }

  return (
    <div className="view-pad max-w-3xl space-y-4 view-in">
      <h1 className="text-4xl font-semibold text-zs-text mb-2">{t('set.title')}</h1>

      <Section title={t('set.language')} desc={t('set.languageDesc')}>
        <div className="flex gap-2">
          {LANGS.map((l) => (
            <button key={l.id} type="button" onClick={() => setLang(l.id)} className={`chip h-9 px-4 text-sm ${lang === l.id ? 'on' : ''}`}>{l.label}</button>
          ))}
        </div>
      </Section>

      <Section title={t('set.look')} desc={t('set.lookDesc')}>
        <div className="grid grid-cols-3 gap-3 mb-3">
          {THEMES.map(({ id, page, bar }) => {
            const on = themeOf(s) === id
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => patch({ theme: id })}
                className={`lift flex flex-col text-left p-2 pb-3 rounded-2xl border transition-colors ${on ? 'border-zs-accent-hi' : 'border-white/10 hover:border-white/20'}`}
              >
                <span className="relative block w-full h-20 rounded-[10px] mb-2.5 overflow-hidden ring-1 ring-inset ring-white/10" style={{ background: page }}>
                  <span className="absolute inset-x-2 bottom-2 h-5 rounded-md overflow-hidden" style={{ background: bar }}>
                    <span className="block h-[2px] w-2/5 bg-zs-accent-hi" />
                  </span>
                </span>
                <span className="w-full px-1.5 text-sm font-semibold text-zs-text flex items-start justify-between gap-2">{t(`theme.${id}`)}{on && <Check className="w-4 h-4 text-zs-accent-light shrink-0" />}</span>
                <span className="px-1.5 block text-xs text-zs-muted mt-1 leading-relaxed">{t(`theme.${id}.desc`)}</span>
              </button>
            )
          })}
        </div>
        <Line label={t('set.dyn')} desc={t('set.dynDesc')}>
          <Toggle label={t('set.dyn')} on={s.dynamicColor !== false} onChange={(v) => patch({ dynamicColor: v })} />
        </Line>
        <Line label={t('set.xmas')} desc={t('set.xmasDesc')}>
          <Toggle label={t('set.xmas')} on={xmasOn(s)} onChange={(v) => patch({ xmas: v })} />
        </Line>
      </Section>

      <Section title={t('set.quality')} desc={t('set.qualityDesc')}>
        {/* Auto is an on/off switch above the tiers: on, Zsound picks per song; a tier clicked turns it off. */}
        <Line label={t('q.auto')} desc={t('q.auto.spec')}>
          <Toggle label={t('q.auto')} on={s.quality === 'auto'} onChange={(v) => patch({ quality: v ? 'auto' : 'zs' })} />
        </Line>
        <div className="grid grid-cols-2 gap-3 mt-3">
          {QUALITIES.map((id) => {
            const on = s.quality === id
            const zs = id === 'zs'
            return (
              <button
                key={id}
                type="button"
                onClick={() => patch({ quality: id })}
                className={`lift relative text-left p-4 rounded-2xl border transition-colors ${on ? 'border-zs-accent-light/40' : 'border-white/10 hover:border-white/20'}`}
                style={{ background: on ? 'var(--glass-blue)' : 'var(--glass)', boxShadow: 'var(--shine)' }}
              >
                {on && <Check className="absolute top-3 right-3 w-4 h-4 text-zs-accent-light" />}
                <div className={`text-sm font-semibold flex items-center gap-1.5 ${zs ? 'zs-badge' : 'text-zs-text'}`}>
                  {zs && <Sparkles className="w-4 h-4" />}{t(`q.${id}` as Key)}
                </div>
                <div className="text-xs text-zs-muted mt-1 leading-relaxed">{t(`q.${id}.spec` as Key)}</div>
              </button>
            )
          })}
        </div>
        <p className="text-xs mt-3 text-zs-muted">
          {t('set.nowStreaming')} :{' '}
          <span className="text-zs-accent-light font-medium">
            {!meta ? t('set.nothing') : meta.engine === 'local'
              ? `${meta.lossless ? `${t(isHiRes(meta) ? 'q.hires' : 'q.lossless')} · ` : ''}${fileSpec(meta)} · ${t('loc.title')}`
              : `${t(`q.${meta.quality}` as Key)}${s.quality === 'auto' ? ' (Auto)' : ''} · ${meta.codec} ${meta.kbps} kbps${meta.sampleRate ? ` · ${meta.sampleRate / 1000} kHz` : ''} · ${meta.engine === 'zs' ? 'ZS Engine' : 'fallback'}`}
          </span>
        </p>
      </Section>

      <Section title={t('set.playback')}>
        <Line label={t('sp.spatialTitle')} desc={t('sp.spatialDesc')}>
          <Toggle label={t('sp.spatialTitle')} on={s.spatial === true} onChange={(v) => patch({ spatial: v })} />
        </Line>
        <Line label={t('kara.optTitle')} desc={t('kara.optDesc')}>
          <Toggle label={t('kara.optTitle')} on={s.karaoke === true} onChange={(v) => { patch({ karaoke: v }); if (!v) setKaraoke(false) }} />
        </Line>
        <Line label={t('sh.title')} desc={t('sh.desc')}>
          <Toggle label={t('sh.title')} on={s.smartShuffle === true} onChange={(v) => patch({ smartShuffle: v })} />
        </Line>
        <Line label={t('nt.title')} desc={t('nt.desc')}>
          <Toggle label={t('nt.title')} on={s.trackToast === true} onChange={(v) => patch({ trackToast: v })} />
        </Line>
        <Line label={t('ai.title')} desc={t('ai.desc')}>
          <Toggle label={t('ai.title')} on={s.zsAi !== false} onChange={(v) => { patch({ zsAi: v }); if (!v) stopAi() }} />
        </Line>
        {s.zsAi !== false && (
          <Line label={t('ly.autoTitle')} desc={t('ly.autoDesc')}>
            <Toggle label={t('ly.autoTitle')} on={s.zsAiAuto !== false} onChange={(v) => patch({ zsAiAuto: v })} />
          </Line>
        )}
        <Line label={t('ad.title')} desc={t('ad.desc')}>
          <Toggle label={t('ad.title')} on={!!s.autoDownload} onChange={(v) => patch({ autoDownload: v })} />
        </Line>
        <Line label={t('set.zsLoudness')} desc={t('set.zsLoudnessDesc')}>
          <Toggle label={t('set.zsLoudness')} on={s.zsLoudness !== false} onChange={(v) => patch({ zsLoudness: v })} />
        </Line>
        <Line label={t('set.normalize')} desc={t('set.normalizeDesc')}>
          <Toggle label={t('set.normalize')} on={s.normalize} onChange={(v) => patch({ normalize: v })} />
        </Line>
        <Line label={t('set.autoplay')} desc={t('set.autoplayDesc')}>
          <Toggle label={t('set.autoplay')} on={s.autoplay} onChange={(v) => patch({ autoplay: v })} />
        </Line>
        <Line label={t('set.crossfade')} desc={t('set.crossfadeDesc')}>
          <div className="flex items-center gap-3 w-44">
            <input
              type="range"
              min={0}
              max={12}
              step={1}
              value={s.crossfade ?? 0}
              aria-label={t('set.crossfade')}
              onChange={(e) => patch({ crossfade: Number(e.target.value) })}
              className="zs-range flex-1"
              style={{ ['--fill' as string]: `${((s.crossfade ?? 0) / 12) * 100}%` }}
            />
            <span className="text-xs text-zs-text tabular-nums w-14 text-right">{s.crossfade ? `${s.crossfade} s` : t('set.crossfadeOff')}</span>
          </div>
        </Line>
      </Section>

      <Section title={t('set.algo')} desc={t('set.algoDesc')}>
        <div className="grid grid-cols-3 gap-3">
          {(['style', 'balanced', 'discover'] as const).map((m) => {
            const on = (s.algoMode ?? 'balanced') === m
            return (
              <button
                key={m}
                type="button"
                onClick={() => patch({ algoMode: m })}
                className={`lift relative text-left p-4 rounded-2xl border transition-colors ${on ? 'border-zs-accent-light/40' : 'border-white/10 hover:border-white/20'}`}
                style={{ background: on ? 'var(--glass-blue)' : 'var(--glass)', boxShadow: 'var(--shine)' }}
              >
                {on && <Check className="absolute top-3 right-3 w-4 h-4 text-zs-accent-light" />}
                <div className="text-sm font-semibold text-zs-text">{t(`algo.${m}` as Key)}</div>
                <div className="text-xs text-zs-muted mt-1 leading-relaxed">{t(`algo.${m}.desc` as Key)}</div>
              </button>
            )
          })}
        </div>
      </Section>

      <Section title={t('hp.title')} desc={t('hp.desc')}>
        <Headphones />
      </Section>

      <Section title={t('set.eq')} desc={t('set.eqDesc')}>
        <Line label={t('set.eqEnable')} desc={s.eqEnabled ? t('set.preset', { p: preset ? t(`eq.${preset}` as Key) : t('set.custom') }) : t('set.off')}>
          <Toggle label={t('set.eqEnable')} on={s.eqEnabled} onChange={(v) => patch({ eqEnabled: v })} />
        </Line>
        <div className={`transition-opacity ${s.eqEnabled ? '' : 'opacity-40 pointer-events-none'}`}>
          <div className="flex flex-wrap gap-2 my-3">
            {(Object.keys(EQ_PRESETS) as (keyof typeof EQ_PRESETS)[]).map((k) => (
              <button key={k} type="button" onClick={() => patch({ eq: [...EQ_PRESETS[k]] })} className={`chip ${preset === k ? 'on' : ''}`}>
                {t(`eq.${k}` as Key)}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-5 gap-4">
            {EQ_BANDS.map((f, i) => (
              <label key={f} className="flex flex-col items-center gap-2">
                <span className="text-xs text-zs-text tabular-nums">{s.eq[i] > 0 ? '+' : ''}{s.eq[i]} dB</span>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={s.eq[i]}
                  aria-label={`${f} Hz`}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    setS((prev) => ({ ...prev, eq: prev.eq.map((g, j) => (j === i ? v : g)) }))
                  }}
                  className="zs-range w-full"
                  style={{ ['--fill' as string]: `${((s.eq[i] + 12) / 24) * 100}%` }}
                />
                <span className="text-[11px] text-zs-muted">{f >= 1000 ? `${f / 1000}k` : f} Hz</span>
              </label>
            ))}
          </div>
        </div>
      </Section>

      <Section title={t('set.perf')}>
        <Line label={t('set.startup')} desc={t('set.startupDesc')}>
          <Toggle label={t('set.startup')} on={startup} onChange={(v) => { window.zsound.startup(v).then(setStartup) }} />
        </Line>
        <Line label={t('set.globalKeys')} desc={t('set.globalKeysDesc')}>
          <Toggle label={t('set.globalKeys')} on={s.globalKeys !== false} onChange={(v) => { patch({ globalKeys: v }); window.zsound.setGlobalKeys(v) }} />
        </Line>
        <Line label={t('set.tray')} desc={t('set.trayDesc')}>
          <Toggle label={t('set.tray')} on={s.closeToTray !== false} onChange={(v) => patch({ closeToTray: v })} />
        </Line>
        {discord && (
          <Line label={t('set.discord')} desc={t('set.discordDesc')}>
            <Toggle label={t('set.discord')} on={s.discord === true} onChange={(v) => patch({ discord: v })} />
          </Line>
        )}
        {info && (
          <Line
            label={t('set.hw')}
            desc={
              <>
                {t(info.hardwareAccelerationPref ? 'set.hwOn' : 'set.hwOff')}
                <br />
                {t('set.hwAudio')}
                {hwPending && <span className="block mt-2 text-zs-accent-light">{t('set.hwPending')}</span>}
              </>
            }
          >
            <div className="flex flex-col items-end gap-2">
              <Toggle label={t('set.hw')} on={info.hardwareAccelerationPref} onChange={setHw} />
              {hwPending && (
                <button type="button" onClick={() => window.zsound.relaunch()} className="btn-primary px-3 h-8 gap-1.5 text-xs whitespace-nowrap">
                  <RotateCw className="w-3.5 h-3.5" />{t('set.hwRestart')}
                </button>
              )}
            </div>
          </Line>
        )}
      </Section>

      <Section title={t('rc.title')} desc={t('rc.desc')}>
        <Remote />
        <Together />
      </Section>

      <Section title={t('upd.title')}>
        <Updates />
      </Section>

      <Section title={t('bk.title')} desc={t('bk.desc')}>
        <Backup />
      </Section>

      <Section title={t('set.shortcuts')}>
        <Shortcuts />
      </Section>

      <p className="text-xs text-zs-muted px-1">{t('set.footer', { v: info?.version ?? '' })}</p>
    </div>
  )
}
