import { useState } from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { House, Search, Library, Settings, Plus, Heart, ChartNoAxesColumn, Bell, Folder, ChevronDown } from 'lucide-react'
import {
  viewAtom, navigateAtom, playlistsAtom, likedAtom, likedIdsAtom, createPlaylistAtom, addToPlaylistAtom, toggleLikeAtom, showToastAtom,
} from '../store/player'
import { Cover, trackDrop } from './ui'
import { useT } from '../i18n'
import type { View, Playlist } from '../types'

const NAV = [
  { kind: 'home', key: 'nav.home', Icon: House },
  { kind: 'search', key: 'nav.search', Icon: Search },
  { kind: 'library', key: 'nav.library', Icon: Library },
  { kind: 'releases', key: 'nav.releases', Icon: Bell },
  { kind: 'stats', key: 'nav.stats', Icon: ChartNoAxesColumn },
] as const

function Count({ n }: { n: number }) {
  const t = useT()
  return <span title={t('lib.songs', { n })} className="pr-1.5 text-xs text-zs-muted tabular-nums">{n || ''}</span>
}

export default function Sidebar() {
  const view = useAtomValue(viewAtom)
  const navigate = useSetAtom(navigateAtom)
  const playlists = useAtomValue(playlistsAtom)
  const liked = useAtomValue(likedAtom)
  const likedIds = useAtomValue(likedIdsAtom)
  const createPlaylist = useSetAtom(createPlaylistAtom)
  const addToPlaylist = useSetAtom(addToPlaylistAtom)
  const toggleLike = useSetAtom(toggleLikeAtom)
  const toast = useSetAtom(showToastAtom)
  const [over, setOver] = useState<string | null>(null)
  const t = useT()
  const is = (v: View) => JSON.stringify(v) === JSON.stringify(view)
  const hover = (key: string) => (on: boolean) => setOver((o) => (on ? key : o === key ? null : o))
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const item = (p: Playlist) => (
    <button
      key={p.id}
      type="button"
      onClick={() => navigate({ kind: 'playlist', id: p.id })}
      {...trackDrop((tr) => addToPlaylist({ id: p.id, tracks: [tr] }), hover(p.id))}
      className={`lib-item group ${is({ kind: 'playlist', id: p.id }) ? 'active' : ''} ${over === p.id ? 'drop-on' : ''}`}
    >
      <Cover src={p.cover ?? p.tracks[0]?.thumbnail} size={96} className="w-8 h-8" rounded="rounded-lg" />
      <span className="flex-1 min-w-0 text-left text-sm text-zs-text truncate hl">{p.name}</span>
      <Count n={p.tracks.length} />
    </button>
  )

  const newPlaylist = () => {
    const id = createPlaylist({ name: t('lib.myPlaylist', { n: playlists.length + 1 }) })
    navigate({ kind: 'playlist', id })
  }

  return (
    <aside className="sidebar w-60 flex-shrink-0 flex flex-col pt-2 px-3 pb-[var(--dock)] gap-0.5">
      {NAV.map(({ kind, key, Icon }) => (
        <button key={kind} type="button" onClick={() => navigate({ kind })} className={`nav-item ${view.kind === kind ? 'active' : ''}`}>
          <Icon className="w-5 h-5" />
          {t(key)}
        </button>
      ))}

      <div className="h-px mx-3 my-3 bg-white/[0.07]" />
      <div className="pl-3 pr-1.5 flex items-center justify-between">
        <span className="text-[13px] font-medium text-zs-muted">{t('nav.yourMusic')}</span>
        <button type="button" title={t('lib.newPlaylist')} aria-label={t('lib.newPlaylist')} onClick={newPlaylist} className="w-7 h-7 rounded-full flex items-center justify-center text-zs-muted hover:text-zs-text hover:bg-white/[0.07] transition-colors">
          <Plus className="w-4 h-4" />
        </button>
      </div>

      <div className="edge-fade flex-1 overflow-y-auto scrollbar-thin flex flex-col gap-0.5 py-1">
        <button
          type="button"
          onClick={() => navigate({ kind: 'liked' })}
          {...trackDrop((tr) => (likedIds.has(tr.id) ? toast(t('toast.alreadyLiked')) : toggleLike(tr)), hover('liked'))}
          className={`lib-item group ${is({ kind: 'liked' }) ? 'active' : ''} ${over === 'liked' ? 'drop-on' : ''}`}
        >
          <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'linear-gradient(135deg, rgb(var(--accent)), rgb(var(--accent-deep)))' }}>
            <Heart className="w-4 h-4 text-white" fill="currentColor" />
          </div>
          <span className="flex-1 min-w-0 text-left text-sm text-zs-text truncate hl">{t('lib.liked')}</span>
          <Count n={liked.length} />
        </button>
        {playlists.filter((p) => !p.folder).map(item)}
        {/* Playlist folders: collapsible groups. */}
        {[...new Set(playlists.map((p) => p.folder).filter((f): f is string => !!f))].sort().map((folder) => (
          <div key={folder}>
            <button type="button" onClick={() => setClosed((c) => ({ ...c, [folder]: !c[folder] }))} className="lib-item group">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(255,255,255,0.06)' }}>
                <Folder className="w-4 h-4 text-zs-accent-light" />
              </div>
              <div className="min-w-0 flex-1 text-left text-sm text-zs-text truncate hl">{folder}</div>
              <ChevronDown className={`w-4 h-4 text-zs-muted transition-transform ${closed[folder] ? '-rotate-90' : ''}`} />
            </button>
            {!closed[folder] && <div className="pl-3 flex flex-col gap-0.5">{playlists.filter((p) => p.folder === folder).map(item)}</div>}
          </div>
        ))}
      </div>

      <button type="button" onClick={() => navigate({ kind: 'settings' })} className={`nav-item ${view.kind === 'settings' ? 'active' : ''}`}>
        <Settings className="w-5 h-5" />
        {t('nav.settings')}
      </button>
    </aside>
  )
}
