// Moods & genres, listening history and new releases of the artists you follow.
import { useEffect, useMemo, useState } from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { History, Bell } from 'lucide-react'
import { playsAtom, followedAtom, navigateAtom, playMixAtom } from '../store/player'
import { toTrack, DAY } from '../audio/insights'
import { fetchReleases, type Release } from '../audio/releases'
import { TrackCard, CollectionCard, Row } from './Cards'
import TrackList from './TrackList'
import { Cover, Skeleton } from './ui'
import { useT, langAtom } from '../i18n'
import type { Mood, Shelf, Track } from '../types'

// --- moods & genres ---
let moodsCache: { lang: string; groups: { title: string; items: Mood[] }[] } | null = null

/** Colored tiles (search page, empty query). Falls back to `fallback` while offline. */
export function MoodGrid({ fallback }: { fallback: React.ReactNode }) {
  const lang = useAtomValue(langAtom)
  const [groups, setGroups] = useState(moodsCache?.lang === lang ? moodsCache.groups : null)
  const [failed, setFailed] = useState(false)
  const navigate = useSetAtom(navigateAtom)

  useEffect(() => {
    if (moodsCache?.lang === lang) return
    let live = true
    window.zsound.moods()
      .then((g) => { moodsCache = { lang, groups: g }; if (live) setGroups(g) })
      .catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [lang])

  if (failed || groups?.length === 0) return <>{fallback}</>
  if (!groups) return <div className="grid grid-cols-3 xl:grid-cols-4 gap-3">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>
  return (
    <div className="space-y-8">
      {groups.map((g) => (
        <section key={g.title}>
          <h2 className="text-xl font-semibold text-zs-text mb-3">{g.title}</h2>
          <div className="grid grid-cols-3 xl:grid-cols-4 gap-3">
            {g.items.map((m) => (
              <button
                key={m.params}
                type="button"
                onClick={() => navigate({ kind: 'mood', params: m.params, title: m.title })}
                className="lift relative h-24 rounded-2xl p-4 text-left text-lg font-semibold text-white border border-white/10 overflow-hidden"
                style={{ background: `linear-gradient(135deg, ${m.color}cc, ${m.color}33 55%, #0a0f1f)` }}
              >
                <span className="relative drop-shadow">{m.title}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

const moodPages = new Map<string, Shelf[]>()

export function MoodView({ params, title }: { params: string; title: string }) {
  const [shelves, setShelves] = useState(moodPages.get(params))
  const [failed, setFailed] = useState(false)
  const playMix = useSetAtom(playMixAtom)
  const t = useT()

  useEffect(() => {
    if (moodPages.has(params)) return
    let live = true
    window.zsound.mood(params)
      .then((s) => { moodPages.set(params, s); if (live) setShelves(s) })
      .catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [params])

  return (
    <div className="view-pad space-y-10 view-in">
      <h1 className="text-5xl font-semibold text-zs-text">{title}</h1>
      {failed && <p className="text-sm text-zs-muted">{t('col.loadFail')}</p>}
      {!shelves && !failed && <div className="flex gap-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="w-40 h-52 flex-shrink-0" />)}</div>}
      {shelves?.map((s) => (
        <Row key={s.title} title={s.title}>
          {s.tracks.map((tr) => <TrackCard key={tr.id} track={tr} onPlay={() => playMix(tr)} />)}
          {s.collections.map((c) => <CollectionCard key={c.id} item={c} />)}
        </Row>
      ))}
    </div>
  )
}

// --- history ---
export function HistoryView() {
  const plays = useAtomValue(playsAtom)
  const lang = useAtomValue(langAtom)
  const t = useT()

  // Newest first, grouped by day; only real listens (30 s or more), last 500.
  const days = useMemo(() => {
    const out: { label: string; tracks: Track[] }[] = []
    const start = new Date().setHours(0, 0, 0, 0)
    const fmt = new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long' })
    for (const p of plays.filter((x) => x.secs >= 30).sort((a, b) => b.at - a.at).slice(0, 500)) {
      const label = p.at >= start ? t('hist.today') : p.at >= start - DAY ? t('hist.yesterday') : fmt.format(p.at)
      let g = out[out.length - 1]
      if (g?.label !== label) out.push(g = { label, tracks: [] })
      g.tracks.push(toTrack(p))
    }
    return out
  }, [plays, lang]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="view-pad space-y-10 view-in">
      <div className="flex items-end gap-6">
        <div className="w-48 h-48 rounded-2xl flex items-center justify-center shadow-2xl flex-shrink-0 border border-white/10" style={{ background: 'linear-gradient(135deg, #2d3f8f, #0d1d55)' }}>
          <History className="w-16 h-16 text-white" />
        </div>
        <div>
          <div className="text-[11px] font-semibold text-zs-muted uppercase tracking-widest">{t('lib.forYou')}</div>
          <h1 className="text-5xl font-semibold text-zs-text my-2">{t('hist.title')}</h1>
        </div>
      </div>
      {days.length === 0 && <p className="text-sm text-zs-muted">{t('hist.empty')}</p>}
      {days.map((d) => (
        <section key={d.label}>
          <h2 className="text-lg font-semibold text-zs-text mb-2 px-1 first-letter:uppercase">{d.label}</h2>
          <TrackList tracks={d.tracks} contextName={t('hist.title')} />
        </section>
      ))}
    </div>
  )
}

// --- new releases ---
let releasesCache: { key: string; list: Release[] } | null = null

export function ReleasesView() {
  const followed = useAtomValue(followedAtom)
  const navigate = useSetAtom(navigateAtom)
  const key = followed.map((a) => a.id).join(',')
  const [list, setList] = useState(releasesCache?.key === key ? releasesCache.list : null)
  const t = useT()

  useEffect(() => {
    if (!followed.length || releasesCache?.key === key) return
    let live = true
    fetchReleases(followed).then((l) => { releasesCache = { key, list: l }; if (live) setList(l) })
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="view-pad space-y-10 view-in">
      <div className="flex items-end gap-6">
        <div className="w-48 h-48 rounded-2xl flex items-center justify-center shadow-2xl flex-shrink-0 border border-white/10" style={{ background: 'linear-gradient(135deg, #2a5bf0, #0f2a7a)' }}>
          <Bell className="w-16 h-16 text-white" />
        </div>
        <div>
          <div className="text-[11px] font-semibold text-zs-muted uppercase tracking-widest">{t('lib.forYou')}</div>
          <h1 className="text-5xl font-semibold text-zs-text my-2">{t('nav.releases')}</h1>
          <div className="text-sm text-zs-muted">{t('rel.desc')}</div>
        </div>
      </div>

      {followed.length > 0 && (
        <section>
          <h2 className="text-xl font-semibold text-zs-text mb-3 px-1">{t('rel.following')}</h2>
          <div className="row-fade flex gap-1 overflow-x-auto pb-2 scrollbar-thin -mx-1 pr-10">
            {followed.map((a) => (
              <button key={a.id} type="button" onClick={() => navigate({ kind: 'artist', id: a.id })} className="card lift group w-32 flex-shrink-0 p-2.5 rounded-2xl text-center">
                <Cover src={a.thumbnail} size={240} className="w-full aspect-square mb-2" rounded="rounded-full" />
                <div className="text-sm text-zs-text truncate hl">{a.name}</div>
              </button>
            ))}
          </div>
        </section>
      )}

      {!followed.length && <p className="text-sm text-zs-muted">{t('rel.empty')}</p>}
      {followed.length > 0 && !list && <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-52" />)}</div>}
      {list && (
        <section>
          <h2 className="text-xl font-semibold text-zs-text mb-3 px-1">{t('rel.latest')}</h2>
          <div className="flex flex-wrap gap-1 -mx-1">
            {list.slice(0, 60).map((r) => <CollectionCard key={r.id} item={{ ...r, subtitle: r.subtitle.includes(r.artist.name) ? r.subtitle : `${r.artist.name} · ${r.subtitle}` }} />)}
          </div>
        </section>
      )}
    </div>
  )
}
