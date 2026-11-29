// New releases of the artists you follow: read from their artist pages, notified on Windows when one drops.
import { getDefaultStore } from 'jotai'
import { followedAtom, seenReleasesAtom, navigateAtom } from '../store/player'
import { tr } from '../i18n'
import { diffReleases, type Release } from './insights'
import type { FollowedArtist } from '../types'

export type { Release }

const yearOf = (s: string) => Number(s.match(/\b(19|20)\d{2}\b/)?.[0] ?? 0)

/** Albums, EPs and singles (MPRE ids) of each artist, newest year first. */
export async function fetchReleases(artists: FollowedArtist[]): Promise<Release[]> {
  const pages = await Promise.all(artists.map((a) => window.zsound.artist(a.id).then((p) => ({ a, p })).catch(() => null)))
  const out: Release[] = []
  const seen = new Set<string>()
  for (const x of pages) {
    if (!x) continue
    for (const s of x.p.shelves) {
      for (const c of s.collections) {
        if (!c.id.startsWith('MPRE') || seen.has(c.id)) continue
        seen.add(c.id)
        out.push({ ...c, artist: x.a, year: yearOf(c.subtitle) })
      }
    }
  }
  return out.sort((a, b) => b.year - a.year)
}

export function startReleaseWatch() {
  const store = getDefaultStore()
  const check = async () => {
    const followed = store.get(followedAtom)
    if (!followed.length) return
    const { fresh, seen } = diffReleases(await fetchReleases(followed), followed, store.get(seenReleasesAtom))
    store.set(seenReleasesAtom, seen)
    for (const r of fresh.slice(0, 3)) {
      const n = new Notification(tr('rel.notif', { a: r.artist.name }), { body: r.title, icon: r.thumbnail, silent: true })
      n.onclick = () => {
        window.zsound.showWindow()
        store.set(navigateAtom, { kind: 'collection', id: r.id })
      }
    }
  }
  setTimeout(() => {
    check().catch(() => {})
    setInterval(() => check().catch(() => {}), 6 * 3600_000)
  }, 30_000)
}
