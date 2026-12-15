// Moods & genres, listening history and new releases of the artists you follow.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { History, Bell } from 'lucide-react'
import { playsAtom, followedAtom, navigateAtom, playMixAtom } from '../store/player'
import { toTrack, DAY } from '../audio/insights'
import { fetchReleases, type Release } from '../audio/releases'
import { TrackCard, CollectionCard, Row } from './Cards'
import TrackList from './TrackList'
import { Cover, Skeleton, sized } from './ui'
import { useT, langAtom } from '../i18n'
import type { Mood, Shelf, Track } from '../types'

// --- moods & genres ---
let moodsCache: { lang: string; groups: { title: string; items: Mood[] }[] } | null = null

// Tile pictures (first playlist of each mood), kept 7 days: an open search page costs no request the next time.
const COVER_KEY = 'zs.moodCovers'
const WEEK = 7 * 86_400_000
let covers: Record<string, { url: string; at: number }> = {}
try { covers = JSON.parse(localStorage.getItem(COVER_KEY) ?? '{}') } catch { /* fresh */ }
const fresh = (p: string) => (covers[p] && Date.now() - covers[p].at < WEEK ? covers[p].url : undefined)
// At most 4 tiles fetch at once, the ones on screen first.
let running = 0
const waiting: (() => void)[] = []
function fetchCover(params: string): Promise<string | null> {
  return new Promise<void>((go) => (running < 4 ? go() : waiting.push(go))).then(async () => {
    running++
    try {
      const url = await window.zsound.moodCover(params)
      if (url) {
        covers[params] = { url, at: Date.now() }
        try { localStorage.setItem(COVER_KEY, JSON.stringify(covers)) } catch { /* full: kept for this session */ }
      }
      return url
    } finally {
      running--
      waiting.shift()?.()
    }
  })
}

function MoodTile({ m, onOpen }: { m: Mood; onOpen: () => void }) {
  const [url, setUrl] = useState(() => fresh(m.params))
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (url || !ref.current) return
    let live = true
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      void fetchCover(m.params).then((u) => { if (live && u) setUrl(u) })
    }, { rootMargin: '200px' })
    io.observe(ref.current)
    return () => { live = false; io.disconnect() }
  }, [m.params, url])
  return (
    <button
      ref={ref}
      type="button"
      onClick={onOpen}
      className="lift group relative h-24 rounded-2xl p-4 text-left text-lg font-semibold text-white overflow-hidden"
      style={{ background: `linear-gradient(135deg, ${m.color}55, #0a0f1f)` }}
    >
      {/* Playlist covers carry their own big title: a light blur and a darker left side keep the photo and let ours
          read first. */}
      {url && <img src={sized(url, 480)} alt="" draggable={false} decoding="async" className="absolute inset-0 w-full h-full object-cover scale-110 blur-[3px] brightness-[0.85] fade-in" />}
      <span className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/35 to-black/10" />
      <span className="absolute left-4 bottom-3 right-4 truncate drop-shadow">{m.title}</span>
    </button>
  )
}

/** Mood and genre tiles with their pictures (search page, empty query). Falls back to `fallback` while offline. */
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
            {g.items.map((m) => <MoodTile key={m.params} m={m} onOpen={() => navigate({ kind: 'mood', params: m.params, title: m.title })} />)}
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
        <div className="w-48 h-48 rounded-2xl flex items-center justify-center shadow-2xl flex-shrink-0 border border-white/10" style={{ background: 'linear-gradient(135deg, rgb(var(--accent-mid)), rgb(var(--accent-deep)))' }}>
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
        <div className="w-48 h-48 rounded-2xl flex items-center justify-center shadow-2xl flex-shrink-0 border border-white/10" style={{ background: 'linear-gradient(135deg, rgb(var(--accent)), rgb(var(--accent-deep)))' }}>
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
