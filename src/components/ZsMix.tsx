// ZS Mix: up to 6 daily mixes made by the ZS algorithm, one per artist you play the most. Our logo on the cover.
import { useEffect, useState } from 'react'
import { getDefaultStore, useAtomValue, useSetAtom } from 'jotai'
import { Play } from 'lucide-react'
import { playsAtom, likedAtom, recentAtom, settingsAtom, navigateAtom, playContextAtom, autoMixAtom, downloadsAtom } from '../store/player'
import { zsMixSeeds, localDay } from '../audio/insights'
import { buildMixFor, cleanAutoMixes } from '../audio/controller'
import { Header } from './CollectionViews'
import { Row } from './Cards'
import TrackList from './TrackList'
import { Cover, Skeleton, DownloadAll } from './ui'
import { useT } from '../i18n'
import type { Track } from '../types'

const COLORS = ['#2a5bf0', '#1c3fb8', '#4a63e0', '#2d3f8f', '#3b4fc9', '#1f5fb0']

/** The Z of the Zsound wordmark. */
export function ZsLogo({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 12.6 14" className={className} fill="none" aria-hidden="true">
      <path d="M1.3 1.3 H9.5 C10.6 1.3 11 2.5 10.2 3.3 L2.4 10.7 C1.6 11.5 2 12.7 3.1 12.7 H11.3" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const today = () => localDay()
let daySeeds: { day: number; seeds: Track[] } | null = null

/** Today's seeds, fixed for the day so "ZS Mix 2" stays the same mix until tomorrow. */
function useZsMixSeeds(): Track[] {
  const plays = useAtomValue(playsAtom)
  const liked = useAtomValue(likedAtom)
  const recent = useAtomValue(recentAtom)
  const day = today()
  if (!daySeeds || daySeeds.day !== day || !daySeeds.seeds.length) daySeeds = { day, seeds: zsMixSeeds(plays, liked, recent, Date.now()) }
  return daySeeds.seeds
}

const pending = new Map<string, Promise<Track[]>>()
const ready = new Map<string, Track[]>()
const keyOf = (seed: Track) => `${today()}:${seed.id}:${getDefaultStore().get(settingsAtom).algoMode ?? 'balanced'}`

function getMix(seed: Track): Promise<Track[]> {
  const key = keyOf(seed)
  let p = pending.get(key)
  if (!p) {
    p = buildMixFor(seed, 49)
      .then((m) => { const list = [seed, ...m]; ready.set(key, list); return list })
      .catch(() => { pending.delete(key); return [seed] })
    pending.set(key, p)
  }
  return p
}

export function ZsMixCover({ seed, n, className = 'w-full aspect-square', rounded = 'rounded-xl', big = false }: {
  seed: Track; n: number; className?: string; rounded?: string; big?: boolean
}) {
  const color = COLORS[(n - 1) % COLORS.length]
  return (
    <div className={`relative overflow-hidden flex-shrink-0 ${rounded} ${className}`}>
      <Cover src={seed.thumbnail} size={big ? 544 : 320} className="cover-zoom w-full h-full" rounded="rounded-none" />
      <div className="absolute inset-0" style={{ background: `linear-gradient(to top, ${color}f2 0%, ${color}70 38%, transparent 68%)` }} />
      <ZsLogo className={`absolute text-white drop-shadow ${big ? 'top-4 left-4 w-6 h-6' : 'top-2.5 left-2.5 w-4 h-4'}`} />
      <div className={`absolute text-white font-semibold leading-tight drop-shadow ${big ? 'left-5 bottom-4 text-3xl' : 'left-3 bottom-2.5 text-lg'}`}>ZS Mix {n}</div>
    </div>
  )
}

function ZsMixCard({ seed, n }: { seed: Track; n: number }) {
  const navigate = useSetAtom(navigateAtom)
  const playContext = useSetAtom(playContextAtom)
  const t = useT()
  const play = async (e: React.MouseEvent) => {
    e.stopPropagation()
    playContext({ tracks: await getMix(seed), index: 0, name: `ZS Mix ${n}` })
  }
  return (
    <div
      className="card lift group w-44 flex-shrink-0 p-3 cursor-pointer"
      onClick={() => navigate({ kind: 'zsmix', n })}
      onMouseEnter={() => { getMix(seed); window.zsound.prefetch(seed.id) }}
    >
      <div className="relative mb-2 overflow-hidden rounded-xl">
        <ZsMixCover seed={seed} n={n} />
        <button
          type="button"
          aria-label={t('player.play')}
          onClick={play}
          className="btn-primary absolute right-2 bottom-2 w-10 h-10 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all"
        >
          <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
        </button>
      </div>
      <div className="text-xs text-zs-muted line-clamp-2">{t('zs.with', { a: seed.artist.split(',')[0] })}</div>
    </div>
  )
}

// Auto downloads: the first 15 songs of each of today's mixes, once a day, when the app is idle.
function autoDownloadMixes(seeds: Track[]) {
  const store = getDefaultStore()
  cleanAutoMixes()
  const day = today()
  if (store.get(autoMixAtom).day === day && store.get(autoMixAtom).ids.length) return
  Promise.all(seeds.map((s) => getMix(s).then((m) => m.slice(0, 15)))).then((lists) => {
    const done = store.get(downloadsAtom)
    const fresh = [...new Map(lists.flat().map((t) => [t.id, t])).values()].filter((t) => !done[t.id])
    // Only what we add here is tracked, so your own downloads are never cleaned up.
    store.set(autoMixAtom, { day, ids: fresh.map((t) => t.id) })
    if (fresh.length) window.zsound.download(fresh, store.get(settingsAtom).quality)
  })
}

export function ZsMixRow() {
  const seeds = useZsMixSeeds()
  const auto = useAtomValue(settingsAtom).autoDownload
  useEffect(() => {
    if (!auto || !seeds.length) return
    const id = requestIdleCallback(() => autoDownloadMixes(seeds), { timeout: 5000 })
    return () => cancelIdleCallback(id)
  }, [auto, seeds])
  if (!seeds.length) return null
  return <Row title="ZS Mix">{seeds.map((s, i) => <ZsMixCard key={s.id} seed={s} n={i + 1} />)}</Row>
}

export function ZsMixView({ n }: { n: number }) {
  const seed = useZsMixSeeds()[n - 1]
  const [tracks, setTracks] = useState<Track[] | undefined>(seed && ready.get(keyOf(seed)))
  const t = useT()

  useEffect(() => {
    if (!seed) return
    let live = true
    getMix(seed).then((list) => { if (live) setTracks(list) })
    return () => { live = false }
  }, [seed?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!seed) return <p className="view-pad text-sm text-zs-muted">{t('smart.empty')}</p>
  const name = `ZS Mix ${n}`
  return (
    <div className="view-pad view-in">
      <Header
        cover={<ZsMixCover seed={seed} n={n} big className="w-48 h-48 shadow-2xl" rounded="rounded-2xl" />}
        kind={t('zs.kind')}
        title={name}
        name={name}
        subtitle={t('zs.desc')}
        tracks={tracks ?? []}
      >
        <DownloadAll tracks={tracks ?? []} />
      </Header>
      {tracks
        ? <TrackList tracks={tracks} contextName={name} />
        : <div className="space-y-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>}
    </div>
  )
}
