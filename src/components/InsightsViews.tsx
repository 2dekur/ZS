import { useEffect, useMemo, useState } from 'react'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import { Repeat, History, Compass, CircleArrowDown, Copy, Sparkles } from 'lucide-react'
import { playsAtom, likedAtom, weeklyAtom, downloadsAtom, showToastAtom } from '../store/player'
import { summarize, onRepeat, forgottenFavorites, discoverySeeds, isoWeek, DAY } from '../audio/insights'
import { buildMix } from '../audio/algo'
import { profile } from '../audio/controller'
import { Header } from './CollectionViews'
import TrackList from './TrackList'
import { Cover, Skeleton, DownloadAll } from './ui'
import { useT, type T } from '../i18n'
import type { SmartId, Track } from '../types'

const SMART: Record<SmartId, { Icon: typeof Repeat; from: string; to: string }> = {
  repeat: { Icon: Repeat, from: '#1c3fb8', to: '#0b2a6b' },
  forgotten: { Icon: History, from: '#2d3f8f', to: '#141d45' },
  weekly: { Icon: Compass, from: '#2a5bf0', to: '#123087' },
}

export function SmartCover({ id, size = 'w-48 h-48', icon = 'w-16 h-16' }: { id: SmartId; size?: string; icon?: string }) {
  const { Icon, from, to } = SMART[id]
  return (
    <div className={`${size} rounded-2xl flex items-center justify-center flex-shrink-0 border border-white/10 shadow-2xl`} style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}>
      <Icon className={`${icon} text-white`} />
    </div>
  )
}

export function SmartView({ id }: { id: SmartId }) {
  const plays = useAtomValue(playsAtom)
  const liked = useAtomValue(likedAtom)
  const [weekly, setWeekly] = useAtom(weeklyAtom)
  const [building, setBuilding] = useState(false)
  const t = useT()
  const now = Date.now()
  const week = isoWeek(now)

  const tracks = useMemo<Track[]>(() => {
    if (id === 'repeat') return onRepeat(plays, now)
    if (id === 'forgotten') return forgottenFavorites(plays, liked, now)
    return weekly?.week === week ? weekly.tracks : []
  }, [id, plays, liked, weekly, week]) // eslint-disable-line react-hooks/exhaustive-deps

  // Weekly discoveries: radios of your top artists, run through the ZS algorithm in Discovery mode,
  // without anything you've ever played. Built once per week.
  useEffect(() => {
    if (id !== 'weekly' || weekly?.week === week || building) return
    const seeds = discoverySeeds(plays, liked, now)
    if (!seeds.length) return
    setBuilding(true)
    Promise.all(seeds.map((s) => window.zsound.radio(s.id).catch(() => [] as Track[])))
      .then((radios) => {
        const p = profile()
        p.recentIds = new Set(plays.map((x) => x.id))
        setWeekly({ week, tracks: buildMix(seeds[0], radios, p, 'discover', 30) })
      })
      .finally(() => setBuilding(false))
  }, [id, week]) // eslint-disable-line react-hooks/exhaustive-deps

  const name = t(`smart.${id}` as const)
  return (
    <div className="view-pad view-in">
      <Header cover={<SmartCover id={id} />} kind={t('lib.forYou')} title={name} name={name} subtitle={t(`smart.${id}.desc` as const)} tracks={tracks}>
        <DownloadAll tracks={tracks} />
      </Header>
      {building && <div className="space-y-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>}
      {!building && (tracks.length ? <TrackList tracks={tracks} contextName={name} /> : <p className="text-sm text-zs-muted">{t('smart.empty')}</p>)}
    </div>
  )
}

export function DownloadsView() {
  const downloads = useAtomValue(downloadsAtom)
  const [items, setItems] = useState<{ track: Track; size: number }[]>([])
  const t = useT()
  const doneCount = Object.values(downloads).filter((d) => d.status === 'done').length

  useEffect(() => { window.zsound.downloads().then(setItems) }, [doneCount])

  const tracks = items.map((i) => i.track)
  const mb = Math.round(items.reduce((s, i) => s + i.size, 0) / 1048576)
  const name = t('nav.downloads')
  return (
    <div className="view-pad view-in">
      <Header
        cover={
          <div className="w-48 h-48 rounded-2xl flex items-center justify-center shadow-2xl flex-shrink-0 border border-white/10" style={{ background: 'linear-gradient(135deg, #1c3fb8, #0d1d55)' }}>
            <CircleArrowDown className="w-16 h-16 text-white" />
          </div>
        }
        kind={t('col.playlist')}
        title={name}
        name={name}
        subtitle={items.length ? t('dl.size', { n: items.length, mb }) : ''}
        tracks={tracks}
      />
      {tracks.length ? <TrackList tracks={tracks} contextName={name} /> : <p className="text-sm text-zs-muted">{t('dl.empty')}</p>}
    </div>
  )
}

type Period = 'month' | 'year' | 'all'

function since(period: Period) {
  if (period === 'month') return Date.now() - 30 * DAY
  if (period === 'year') return new Date(new Date().getFullYear(), 0, 1).getTime()
  return 0
}

// Text-only share card (cover images from other sites would block canvas export).
function shareImage(s: ReturnType<typeof summarize>, periodLabel: string, t: T): string {
  const c = document.createElement('canvas')
  c.width = 1080
  c.height = 1350
  const g = c.getContext('2d')!
  const bg = g.createLinearGradient(0, 0, 1080, 1350)
  bg.addColorStop(0, '#0d1d55')
  bg.addColorStop(0.55, '#05070d')
  bg.addColorStop(1, '#1c3fb8')
  g.fillStyle = bg
  g.fillRect(0, 0, 1080, 1350)
  const font = (size: number, weight = 600) => `${weight} ${size}px "Segoe UI Variable Display", "Segoe UI", sans-serif`
  g.fillStyle = '#8fb0ff'
  g.font = font(44)
  g.fillText('ZS Wrapped', 80, 130)
  g.fillStyle = '#7d879c'
  g.font = font(34, 400)
  g.fillText(periodLabel, 80, 185)
  g.fillStyle = '#ffffff'
  g.font = font(150, 700)
  g.fillText(s.minutes.toLocaleString(), 80, 380)
  g.fillStyle = '#d7deec'
  g.font = font(40, 400)
  g.fillText(t('st.minutes'), 80, 440)
  const list = (title: string, rows: string[], y: number) => {
    g.fillStyle = '#8fb0ff'
    g.font = font(36)
    g.fillText(title, 80, y)
    rows.slice(0, 5).forEach((row, i) => {
      g.fillStyle = i === 0 ? '#ffffff' : '#d7deec'
      g.font = font(i === 0 ? 46 : 38, i === 0 ? 700 : 500)
      const text = `${i + 1}  ${row}`
      g.fillText(text.length > 38 ? `${text.slice(0, 37)}…` : text, 80, y + 70 + i * 62)
    })
  }
  list(t('st.topArtists'), s.artists.map((a) => a.name), 560)
  list(t('st.topTracks'), s.tracks.map((x) => x.track.title), 960)
  g.fillStyle = '#8fb0ff'
  g.font = font(34, 700)
  g.fillText('Zsound', 80, 1290)
  return c.toDataURL('image/png')
}

export function StatsView() {
  const plays = useAtomValue(playsAtom)
  const [period, setPeriod] = useState<Period>('month')
  const toast = useSetAtom(showToastAtom)
  const t = useT()
  const s = useMemo(() => summarize(plays, since(period)), [plays, period])
  const label = t(period === 'month' ? 'st.month' : period === 'year' ? 'st.year' : 'st.all')

  return (
    <div className="view-pad space-y-10 view-in">
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold text-zs-muted uppercase tracking-widest flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5 text-zs-accent-light" />{label}</div>
          <h1 className="text-5xl font-semibold text-zs-text mt-2">{t('st.title')}</h1>
        </div>
        <div className="flex gap-2">
          {(['month', 'year', 'all'] as Period[]).map((p) => (
            <button key={p} type="button" onClick={() => setPeriod(p)} className={`chip h-9 px-4 text-sm ${period === p ? 'on' : ''}`}>
              {t(p === 'month' ? 'st.month' : p === 'year' ? 'st.year' : 'st.all')}
            </button>
          ))}
        </div>
      </div>

      {s.plays === 0 ? (
        <p className="text-sm text-zs-muted">{t('st.empty')}</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            {[[s.minutes.toLocaleString(), t('st.minutes')], [s.plays.toLocaleString(), t('st.tracks')], [s.distinctArtists.toLocaleString(), t('st.artists')]].map(([n, l]) => (
              <div key={l} className="panel p-5">
                <div className="text-4xl font-semibold text-zs-accent-light tabular-nums">{n}</div>
                <div className="text-sm text-zs-muted mt-1">{l}</div>
              </div>
            ))}
          </div>

          <section>
            <h2 className="text-xl font-semibold text-zs-text mb-3 px-1">{t('st.topArtists')}</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
              {s.artists.slice(0, 6).map((a, i) => (
                <div key={a.name} className="card p-3 rounded-2xl text-center">
                  <Cover src={a.thumbnail} size={240} className="w-full aspect-square mb-2" rounded="rounded-full" />
                  <div className="text-sm text-zs-text truncate"><span className="text-zs-accent-light font-semibold">{i + 1}</span> {a.name}</div>
                  <div className="text-xs text-zs-muted">{a.minutes} min</div>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-zs-text mb-3 px-1">{t('st.topTracks')}</h2>
            <TrackList tracks={s.tracks.slice(0, 10).map((x) => x.track)} contextName={t('st.topTracks')} />
          </section>

          <div className="flex items-center justify-between gap-4">
            {s.topHour !== null && <p className="text-sm text-zs-muted">{t('st.hour', { h: `${s.topHour} h` })}</p>}
            <button
              type="button"
              onClick={async () => { if (await window.zsound.copyImage(shareImage(s, label, t))) toast(t('st.copied')) }}
              className="btn-primary h-10 px-5 gap-2 text-sm"
            >
              <Copy className="w-4 h-4" />{t('st.share')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
