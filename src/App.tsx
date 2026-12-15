import { Component, type ReactNode } from 'react'
import { useAtomValue } from 'jotai'
import { tr } from './i18n'
import { viewAtom } from './store/player'
import Titlebar from './components/Titlebar'
import Sidebar from './components/Sidebar'
import HomeView from './components/HomeView'
import SearchView from './components/SearchView'
import LibraryView from './components/LibraryView'
import SettingsView from './components/SettingsView'
import { CollectionView, LikedView, PlaylistView } from './components/CollectionViews'
import ArtistView from './components/ArtistView'
import { StatsView, DownloadsView, SmartView } from './components/InsightsViews'
import { ZsMixView } from './components/ZsMix'
import { ReleasesView, HistoryView, MoodView } from './components/DiscoverViews'
import NowPlaying from './components/NowPlaying'
import LocalView, { LocalEditDialog } from './components/LocalView'
import RightPanel from './components/RightPanel'
import Player from './components/Player'
import ContextMenu from './components/ContextMenu'
import Toast from './components/Toast'
import UpdateNotice from './components/UpdateNotice'
import Snow from './components/Snow'

// A page that throws only takes itself down: the sidebar, the player and the music keep going, "Retry" rebuilds it.
class PageGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: Error) { console.error('[page]', e) }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="view-pad flex flex-col items-start gap-3">
        <p className="text-zs-text">{tr('err.page')}</p>
        <button type="button" onClick={() => this.setState({ failed: false })} className="chip h-9 px-4 text-sm">{tr('err.retry')}</button>
      </div>
    )
  }
}

function Main() {
  const view = useAtomValue(viewAtom)
  switch (view.kind) {
    case 'home': return <HomeView />
    case 'search': return <SearchView />
    case 'library': return <LibraryView />
    case 'liked': return <LikedView />
    case 'settings': return <SettingsView />
    case 'playlist': return <PlaylistView id={view.id} />
    case 'collection': return <CollectionView key={view.id} id={view.id} />
    case 'artist': return <ArtistView key={view.id} id={view.id} />
    case 'stats': return <StatsView />
    case 'downloads': return <DownloadsView />
    case 'smart': return <SmartView key={view.id} id={view.id} />
    case 'zsmix': return <ZsMixView key={view.n} n={view.n} />
    case 'releases': return <ReleasesView />
    case 'history': return <HistoryView />
    case 'mood': return <MoodView key={view.params} params={view.params} title={view.title} />
    case 'local': return <LocalView />
  }
}

export default function App() {
  const view = useAtomValue(viewAtom)
  return (
    <div className="app-root flex flex-col h-screen text-zs-text overflow-hidden select-none">
      <div className="dyn-wash" aria-hidden />
      <Titlebar />
      {/* One surface: no boxes between sidebar, content and panel, only materials that fade into each other. */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <Sidebar />
        <main key={JSON.stringify(view)} className="edge-fade flex-1 min-w-0 overflow-y-auto scrollbar-thin pb-[var(--dock)]">
          <PageGuard key={JSON.stringify(view)}><Main /></PageGuard>
        </main>
        <RightPanel />
      </div>
      <Player />
      <ContextMenu />
      <LocalEditDialog />
      <Toast />
      <UpdateNotice />
      <NowPlaying />
      <Snow />
    </div>
  )
}
