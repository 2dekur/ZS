// Music on this PC: the files of the folders you picked, with their tags and covers, played like everything else.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAtom } from 'jotai'
import { HardDrive, FolderPlus, X, Search, LoaderCircle, CopyX, ImagePlus } from 'lucide-react'
import { Header } from './CollectionViews'
import TrackList from './TrackList'
import { Cover, Skeleton, squareJpeg } from './ui'
import { editLocalAtom, currentTrackAtom } from '../store/player'
import { duplicates } from '../audio/algo'
import { useT } from '../i18n'
import type { Track } from '../types'


/** Edit a file's title, artist, album and cover inside Zsound (the file itself is never written). */
export function LocalEditDialog() {
  const [track, setTrack] = useAtom(editLocalAtom)
  const [current, setCurrent] = useAtom(currentTrackAtom)
  const [form, setForm] = useState({ title: '', artist: '', album: '' })
  const [cover, setCover] = useState<string | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const t = useT()

  useEffect(() => {
    if (!track) return
    setForm({ title: track.title, artist: track.artist, album: track.album })
    setCover(undefined)
  }, [track])

  if (!track) return null
  const close = () => { if (!busy) setTrack(null) }
  const save = async () => {
    setBusy(true)
    try {
      // Only what changed: an untouched field keeps following the file's own tag.
      const patch: Parameters<typeof window.zsound.localEdit>[1] = {}
      for (const k of ['title', 'artist', 'album'] as const) if (form[k].trim() !== track[k]) patch[k] = form[k].trim()
      if (cover !== undefined) patch.cover = cover
      const list = await window.zsound.localEdit(track.id, patch)
      const fresh = list.find((x) => x.id === track.id)
      if (fresh && current?.id === track.id) setCurrent({ ...current, ...fresh })
      setTrack(null)
    } finally { setBusy(false) }
  }
  const pick = async (f: File | undefined) => { if (f) setCover((await squareJpeg(f)) ?? undefined) }

  const fields = [['title', 'loc.fTitle'], ['artist', 'loc.fArtist'], ['album', 'loc.fAlbum']] as const
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 fade-in" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div role="dialog" aria-label={t('loc.edit')} className="ctx-menu w-[30rem] p-6 rounded-2xl pop-in" onKeyDown={(e) => { if (e.key === 'Escape') close() }}>
        <h2 className="text-lg font-semibold text-zs-text">{t('loc.edit')}</h2>
        <p className="text-xs text-zs-muted mt-1 mb-4">{t('loc.note')}</p>
        <div className="flex gap-4">
          <div className="flex flex-col items-center gap-2 w-28 flex-shrink-0">
            {cover ? <img src={cover} alt="" className="w-28 h-28 rounded-xl object-cover" /> : <Cover src={cover === null ? undefined : track.thumbnail} size={240} className="w-28 h-28" rounded="rounded-xl" />}
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
            <button type="button" onClick={() => file.current?.click()} className="chip h-7 px-2.5 text-xs inline-flex items-center gap-1"><ImagePlus className="w-3.5 h-3.5" />{t('loc.cover')}</button>
            {track.thumbnail.includes('?v=') || cover ? <button type="button" onClick={() => setCover(null)} className="text-[11px] text-zs-muted hover:text-zs-accent-light">{t('loc.coverReset')}</button> : null}
          </div>
          <div className="flex-1 min-w-0 space-y-2">
            {fields.map(([k, label]) => (
              <label key={k} className="block">
                <span className="text-xs text-zs-muted">{t(label)}</span>
                <input
                  value={form[k]}
                  maxLength={200}
                  spellCheck={false}
                  onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                  onKeyDown={(e) => { if (e.key === 'Enter') void save() }}
                  className="search-box mt-0.5 w-full px-3 h-9 rounded-xl bg-transparent outline-none text-sm text-zs-text"
                />
              </label>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-2 mt-5">
          <button type="button" disabled={busy} onClick={close} className="chip h-9 px-4 text-sm disabled:opacity-40">{t('imp.cancel')}</button>
          <button type="button" disabled={busy} onClick={() => void save()} className="btn-primary h-9 px-4 gap-2 text-sm disabled:opacity-40">
            {busy && <LoaderCircle className="w-4 h-4 animate-spin" />}{t('loc.save')}
          </button>
        </div>
      </div>
    </div>
  )
}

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

  const dupes = useMemo(() => duplicates(tracks ?? []), [tracks])
  const [onlyDupes, setOnlyDupes] = useState(false)
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return (onlyDupes ? dupes : tracks ?? []).filter((tr) => words.every((w) => `${tr.title} ${tr.artist} ${tr.album}`.toLowerCase().includes(w)))
  }, [tracks, dupes, onlyDupes, q])

  const name = t('loc.title')
  return (
    <div className="view-pad view-in">
      <Header
        cover={
          <div className="w-48 h-48 rounded-2xl flex items-center justify-center shadow-2xl flex-shrink-0" style={{ background: 'linear-gradient(135deg, rgb(var(--accent-mid)), rgb(var(--accent-deep)))', boxShadow: 'var(--rim)' }}>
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
          {(dupes.length > 0 || onlyDupes) && (
            <button type="button" aria-pressed={onlyDupes} title={t('loc.dupesDesc')} onClick={() => setOnlyDupes(!onlyDupes)} className={`chip h-8 inline-flex items-center gap-1.5 ${onlyDupes ? 'on' : ''}`}>
              <CopyX className="w-3.5 h-3.5" />{t('loc.dupes', { n: dupes.length })}
            </button>
          )}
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
