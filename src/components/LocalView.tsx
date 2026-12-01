// Music on this PC: the files of the folders you picked, with their tags and covers, played like everything else.
import { useEffect, useMemo, useState } from 'react'
import { HardDrive, FolderPlus, X, Search, LoaderCircle } from 'lucide-react'
import { Header } from './CollectionViews'
import TrackList from './TrackList'
import { Skeleton } from './ui'
import { useT } from '../i18n'
import type { Track } from '../types'

export default function LocalView() {
  const [tracks, setTracks] = useState<Track[] | null>(null)
  const [folders, setFolders] = useState<string[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const t = useT()

  const load = () => Promise.all([window.zsound.localList(), window.zsound.localFolders()]).then(([l, f]) => { setTracks(l); setFolders(f) })
  useEffect(() => {
    void load()
    return window.zsound.onLocalChanged(() => void load())
  }, [])

  const add = async () => {
    setBusy(true)
    try { if (await window.zsound.localAdd()) await load() } finally { setBusy(false) }
  }
  const remove = async (dir: string) => {
    setBusy(true)
    try { await window.zsound.localRemove(dir); await load() } finally { setBusy(false) }
  }

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return (tracks ?? []).filter((tr) => words.every((w) => `${tr.title} ${tr.artist} ${tr.album}`.toLowerCase().includes(w)))
  }, [tracks, q])

  const name = t('loc.title')
  return (
    <div className="view-pad view-in">
      <Header
        cover={
          <div className="w-48 h-48 rounded-2xl flex items-center justify-center shadow-2xl flex-shrink-0" style={{ background: 'linear-gradient(135deg, #2d3f8f, #0d1d55)', boxShadow: 'var(--rim)' }}>
            <HardDrive className="w-16 h-16 text-white" />
          </div>
        }
        kind={t('loc.kind')}
        title={name}
        name={name}
        subtitle={t('loc.folders', { n: folders.length })}
        tracks={shown}
      >
        <button type="button" onClick={add} disabled={busy} className="chip h-9 px-4 inline-flex items-center gap-2 text-sm">
          {busy ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <FolderPlus className="w-4 h-4" />}{t('loc.add')}
        </button>
      </Header>

      {folders.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-5">
          {folders.map((f) => (
            <span key={f} className="chip h-8 inline-flex items-center gap-2 max-w-full">
              <span className="truncate max-w-[22rem]" title={f}>{f}</span>
              <button type="button" aria-label={t('loc.remove')} title={t('loc.remove')} onClick={() => remove(f)} disabled={busy} className="text-zs-muted hover:text-zs-accent-light"><X className="w-3.5 h-3.5" /></button>
            </span>
          ))}
          <div className="search-box flex items-center gap-2 px-3 h-8 rounded-full ml-auto">
            <Search className="w-3.5 h-3.5 text-zs-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('loc.search')} spellCheck={false} className="bg-transparent outline-none text-sm text-zs-text placeholder:text-zs-muted w-48" />
          </div>
        </div>
      )}

      {!tracks && <div className="space-y-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>}
      {tracks && !folders.length && <p className="text-sm text-zs-muted">{t('loc.empty')}</p>}
      {tracks && folders.length > 0 && <TrackList tracks={shown} contextName={name} />}
    </div>
  )
}
