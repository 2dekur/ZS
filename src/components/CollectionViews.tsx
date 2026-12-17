import { useEffect, useState } from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { Play, Shuffle, Heart, Trash, LibraryBig, ImagePlus, Folder, Search } from 'lucide-react'
import {
  playContextAtom, shuffleAtom, likedAtom, playlistsAtom, renamePlaylistAtom, deletePlaylistAtom,
  createPlaylistAtom, backAtom, showToastAtom, movePlaylistTrackAtom, updatePlaylistAtom,
} from '../store/player'
import TrackList from './TrackList'
import { Cover, IconBtn, Skeleton, formatTime, DownloadAll, isYtEditorial, cleanSubtitle, squareJpeg } from './ui'
import { useT } from '../i18n'
import type { CollectionPage, Track } from '../types'

export function Header({ cover, kind, title, name, subtitle, tracks, children }: {
  cover: React.ReactNode
  kind: string
  title: React.ReactNode
  name: string
  subtitle: string
  tracks: Track[]
  children?: React.ReactNode
}) {
  const playContext = useSetAtom(playContextAtom)
  const setShuffle = useSetAtom(shuffleAtom)
  const t = useT()
  const total = tracks.reduce((s, tr) => s + tr.duration, 0)
  return (
    <>
      <div className="flex items-end gap-6 mb-6">
        {cover}
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-zs-muted uppercase tracking-widest">{kind}</div>
          <div className="text-5xl font-semibold text-zs-text my-2 truncate">{title}</div>
          <div className="text-sm text-zs-muted">
            {subtitle}{subtitle ? ' · ' : ''}{t('col.songs', { n: tracks.length })}{total ? `, ${formatTime(total)}` : ''}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-4 mb-4">
        <button
          type="button"
          aria-label={t('col.play')}
          title={t('col.play')}
          disabled={!tracks.length}
          onClick={() => { setShuffle(false); playContext({ tracks, index: 0, name }) }}
          className="btn-primary w-14 h-14 disabled:opacity-30"
        >
          <Play className="w-6 h-6 ml-0.5" fill="currentColor" />
        </button>
        <IconBtn
          title={t('col.shuffle')}
          disabled={!tracks.length}
          onClick={() => { setShuffle(true); playContext({ tracks, index: Math.floor(Math.random() * tracks.length), name }) }}
          className="w-10 h-10"
        >
          <Shuffle className="w-6 h-6" />
        </IconBtn>
        {children}
      </div>
    </>
  )
}

const pageCache = new Map<string, CollectionPage>()
function cachePage(id: string, p: CollectionPage) {
  pageCache.delete(id)
  pageCache.set(id, p)
  if (pageCache.size > 40) pageCache.delete(pageCache.keys().next().value!)
}

export function CollectionView({ id }: { id: string }) {
  const [page, setPage] = useState<CollectionPage | undefined>(pageCache.get(id))
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const createPlaylist = useSetAtom(createPlaylistAtom)
  const toast = useSetAtom(showToastAtom)
  const t = useT()

  useEffect(() => {
    setFailed(false)
    const hit = attempt === 0 ? pageCache.get(id) : undefined
    setPage(hit)
    if (hit) return
    let live = true
    // First ~100 tracks right away; long playlists fill in behind.
    window.zsound.collection(id)
      .then((p) => {
        if (live) setPage(p)
        if (p.tracks.length < 100) {
          cachePage(id, p)
          return
        }
        return window.zsound.collection(id, true)
          .then((full) => { cachePage(id, full); if (live) setPage(full) })
          .catch(() => { cachePage(id, p) })
      })
      .catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [id, attempt])

  if (failed) {
    return (
      <div className="view-pad flex flex-col items-start gap-3">
        <p className="text-sm text-zs-muted">{t('col.loadFail')}</p>
        <button type="button" onClick={() => setAttempt((a) => a + 1)} className="chip h-9 px-4 text-sm">{t('err.retry')}</button>
      </div>
    )
  }
  if (!page) {
    return (
      <div className="view-pad space-y-4">
        <div className="flex items-end gap-6"><Skeleton className="w-48 h-48" /><Skeleton className="h-12 w-80" /></div>
        {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}
      </div>
    )
  }
  const isAlbum = id.startsWith('MPRE')
  return (
    <div className="view-pad view-in">
      <Header
        cover={
          <div className="w-48 h-48 flex-shrink-0 overflow-hidden rounded-2xl shadow-2xl">
            <Cover src={page.thumbnail} size={544} yt={isYtEditorial(id)} className="w-48 h-48" rounded="rounded-none" />
          </div>
        }
        kind={t(isAlbum ? 'col.album' : 'col.playlist')}
        title={page.title}
        name={page.title}
        subtitle={cleanSubtitle(page.subtitle)}
        tracks={page.tracks}
      >
        <IconBtn
          title={t('col.save')}
          onClick={() => { createPlaylist({ name: page.title, tracks: page.tracks }); toast(t('col.saved', { t: page.title })) }}
          className="w-10 h-10"
        >
          <LibraryBig className="w-6 h-6" />
        </IconBtn>
        <DownloadAll tracks={page.tracks} />
      </Header>
      <TrackList tracks={page.tracks} contextName={page.title} showAlbum={!isAlbum} />
    </div>
  )
}

export function LikedView() {
  const liked = useAtomValue(likedAtom)
  const t = useT()
  return (
    <div className="view-pad view-in">
      <Header
        cover={
          <div className="w-48 h-48 rounded-2xl flex items-center justify-center shadow-2xl flex-shrink-0 border border-white/10" style={{ background: 'linear-gradient(135deg, rgb(var(--accent-mid)), rgb(var(--accent)) 55%, rgb(var(--accent-deep)))' }}>
            <Heart className="w-16 h-16 text-white" fill="currentColor" />
          </div>
        }
        kind={t('col.playlist')}
        title={t('lib.liked')}
        name={t('lib.liked')}
        subtitle=""
        tracks={liked}
      >
        <DownloadAll tracks={liked} />
      </Header>
      {liked.length ? <TrackList tracks={liked} contextName={t('lib.liked')} /> : <p className="text-sm text-zs-muted">{t('col.emptyLiked')}</p>}
    </div>
  )
}

export function PlaylistView({ id }: { id: string }) {
  const playlists = useAtomValue(playlistsAtom)
  const playlist = playlists.find((p) => p.id === id)
  const update = useSetAtom(updatePlaylistAtom)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('custom')
  const rename = useSetAtom(renamePlaylistAtom)
  const remove = useSetAtom(deletePlaylistAtom)
  const move = useSetAtom(movePlaylistTrackAtom)
  const back = useSetAtom(backAtom)
  const [editing, setEditing] = useState(false)
  const t = useT()

  if (!playlist) return <p className="view-pad text-sm text-zs-muted">{t('col.deleted')}</p>

  const title = editing ? (
    <input
      autoFocus
      defaultValue={playlist.name}
      onBlur={(e) => { rename({ id, name: e.target.value }); setEditing(false) }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') setEditing(false)
      }}
      className="bg-white/10 rounded-xl px-2 outline-none w-full text-5xl font-semibold"
    />
  ) : (
    <span title={t('col.rename')} className="cursor-text" onClick={() => setEditing(true)}>{playlist.name}</span>
  )

  // Your own cover: any image, cropped square and saved as a 512 px JPEG.
  const pickCover = async (file: File | undefined) => {
    if (!file) return
    const cover = await squareJpeg(file)
    if (cover) update({ id, patch: { cover } })
  }

  // Search and sort inside the playlist; drag & drop reordering only in your own order.
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const rows = playlist.tracks
    .map((tr, i) => ({ tr, i }))
    .filter(({ tr }) => words.every((w) => `${tr.title} ${tr.artist} ${tr.album}`.toLowerCase().includes(w)))
  if (sort !== 'custom') rows.sort((a, b) => (sort === 'duration' ? a.tr.duration - b.tr.duration : a.tr[sort].localeCompare(b.tr[sort])))
  const custom = sort === 'custom' && !words.length
  const folders = [...new Set(playlists.map((p) => p.folder).filter((f): f is string => !!f))]

  return (
    <div className="view-pad view-in">
      <Header
        cover={
          <label className="group relative w-48 h-48 flex-shrink-0 cursor-pointer rounded-2xl overflow-hidden shadow-2xl" title={t('pl.cover')}>
            <Cover src={playlist.cover ?? playlist.tracks[0]?.thumbnail} size={544} className="w-48 h-48" rounded="rounded-none" />
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity text-sm font-semibold text-white">
              <ImagePlus className="w-7 h-7" />{t('pl.cover')}
            </span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => { void pickCover(e.target.files?.[0]); e.target.value = '' }} />
          </label>
        }
        kind={t('col.playlist')}
        title={title}
        name={playlist.name}
        subtitle=""
        tracks={playlist.tracks}
      >
        <IconBtn
          title={t('col.delete')}
          onClick={() => { if (window.confirm(t('col.confirmDelete', { t: playlist.name }))) { remove(id); back() } }}
          className="w-10 h-10"
        >
          <Trash className="w-5 h-5" />
        </IconBtn>
        <DownloadAll tracks={playlist.tracks} />
        {playlist.cover && <button type="button" onClick={() => update({ id, patch: { cover: '' } })} className="chip h-8">{t('pl.coverRemove')}</button>}
      </Header>

      <textarea
        defaultValue={playlist.description ?? ''}
        key={`d-${id}`}
        placeholder={t('pl.description')}
        rows={1}
        maxLength={500}
        onBlur={(e) => update({ id, patch: { description: e.target.value } })}
        className="w-full max-w-2xl -mt-2 mb-4 bg-transparent resize-none outline-none text-sm text-zs-muted placeholder:text-zs-muted/60 focus:text-zs-text"
      />

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <label className="chip h-8 inline-flex items-center gap-2">
          <Folder className="w-3.5 h-3.5" />
          <input
            key={`f-${id}`}
            list="zs-folders"
            defaultValue={playlist.folder ?? ''}
            placeholder={t('pl.folder')}
            maxLength={60}
            onBlur={(e) => update({ id, patch: { folder: e.target.value } })}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
            className="bg-transparent outline-none w-36 placeholder:text-zs-muted"
          />
          <datalist id="zs-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
        </label>
        <div className="search-box flex items-center gap-2 px-3 h-8 rounded-full ml-auto">
          <Search className="w-3.5 h-3.5 text-zs-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('pl.search')} spellCheck={false} className="bg-transparent outline-none text-sm text-zs-text placeholder:text-zs-muted w-44" />
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={t('pl.sort')} className="chip h-8 outline-none cursor-pointer">
          {SORTS.map((k) => <option key={k} value={k} className="bg-[#0b1020]">{t(`pl.sort.${k}`)}</option>)}
        </select>
      </div>

      {playlist.tracks.length
        ? <TrackList
            tracks={rows.map((r) => r.tr)}
            contextName={playlist.name}
            playlistId={id}
            indexOf={(row) => rows[row].i}
            onReorder={custom ? (from, to) => move({ id, from, to }) : undefined}
          />
        : <p className="text-sm text-zs-muted">{t('col.emptyPlaylist')}</p>}
    </div>
  )
}

type Sort = 'custom' | 'title' | 'artist' | 'album' | 'duration'
const SORTS: Sort[] = ['custom', 'title', 'artist', 'album', 'duration']
