// What makes two uploads the same song: the title without the upload's labels, the version (live, remix…), the artist
// and the length. Puts the official song first, swaps a music video for its song, never lists a song twice.
// Pure and without imports: used by both processes of the app.
interface Song { id: string; title: string; artist: string; duration: number; thumbnail?: string }

// Words that only describe the upload, and words that make it another recording.
const LABELS = /\b(clip|video|videoclip|audio|visuali[sz]er|lyrics?|paroles|officiel(le)?|official|music|hd|hq|4k|explicit|radio edit|(single|album) version|remaster(ed|ise)?)\b/g
const VERSIONS = /\b(live|remix|mix|acoustic|acoustique|instrumental|karaoke|slowed|sped up|reverb|nightcore|cover|reprise|demo|unplugged|sessions?|medley|mashup|edit|extended|a ?cappella|orchestral|piano|version|freestyle|en concert|parody|parodie|part|pt|\d+)\b/g
// Another take than the studio song. "Live" and the like only as a label: "Live Your Life" is a title.
const TAKES = /\b(remix|slowed|sped ?up|reverb|nightcore|8d|karaoke|instrumental|a ?cappella|bass ?boost(ed)?|10? hours?|clip officiel|official (music )?video)\b|([([]|\s[-–—]\s)[^)\]]*\b(live|en concert|acoustic|acoustique|cover)\b/i
export const isTake = (title: string) => TAKES.test(title)

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const names = (t: { artist: string }) => t.artist.split(/, | & | et | x /i).map((n) => plain(n).replace(/ ?vevo$/, '')).filter(Boolean)

export function titleOf(t: { title: string; artist: string }) {
  const who = names(t)
  // "Artist - Title", as uploads are often named.
  const dash = t.title.split(/\s[-–—]\s/)
  const title = dash.length > 1 && who.some((n) => plain(dash[0]).includes(n)) ? dash.slice(1).join(' ') : t.title
  const noFeat = title.replace(/[([](feat|ft|avec|with|prod)\b[^)\]]*[)\]]/gi, ' ').replace(/\s(feat|ft|prod)\b\.?.*$/i, ' ')
  const all = plain(noFeat).replace(LABELS, ' ')
  const core = plain(plain(noFeat.replace(/\(.*?\)|\[.*?\]/g, ' ')).replace(LABELS, ' ')) || plain(noFeat)
  return { core, versions: [...new Set(all.match(VERSIONS) ?? [])].sort().join() }
}

// "(avec X)", "[feat. X & Y]", "Title ft. X": who else is on the song. "(With You)" is part of a title.
const GUESTS = /\s*[([](?:feat|ft|featuring|avec|with)\b\.?\s*([^)\]]+)[)\]]|\s(?:feat|ft|featuring)\b\.?\s+((?:(?!\s[-–—]\s)[^()[\]])+)$/i
const NOT_A_NAME = /^(?:(?:me|you|u|us|him|her|them|it|my|your|or|moi|toi|lui|elle|eux|nous|vous|mon|ma|mes|ton|ta|tes|ou)(?![\p{L}\p{N}])|(?-i:a|an|the|un|une|le|la|les) )/iu

/** Every artist of a song goes in its artist line, and the title keeps only the title:
 *  "Qui sait ? (avec ElGrandeToto)" by Niro is "Qui sait ?" by Niro, ElGrandeToto. */
export function credit<T extends { title: string; artist: string; artistId?: string; artistIds?: string[] }>(t: T): T {
  const m = GUESTS.exec(t.title)
  const guests = (m?.[1] ?? m?.[2])?.trim()
  const title = m ? t.title.replace(m[0], '').trim() : ''
  if (!guests || !title || (/^\s*.?(with|avec)/i.test(m![0]) && NOT_A_NAME.test(guests))) return t
  const here = plain(t.artist)
  const added = guests.split(/\s*(?:,|&|\s(?:et|and|x)\s)\s*/i).map((n) => n.trim()).filter((n) => n && !` ${here} `.includes(` ${plain(n)} `))
  if (!added.length) return { ...t, title }
  const main = t.artist.split(', ')
  const ids = t.artistIds?.length === main.length ? t.artistIds : main.map((_, i) => (i ? '' : t.artistId ?? ''))
  return { ...t, title, artist: [...main, ...added].join(', '), artistIds: [...ids, ...added.map(() => '')] }
}

/** A music video and its song: same title, an artist in common, same version (live, remix…) and a length that fits
 *  (videos add intros and scenes). */
export function sameSong(clip: Song, song: Song): boolean {
  const a = titleOf(clip)
  const b = titleOf(song)
  const who = new Set(names(clip))
  return a.core === b.core && a.versions === b.versions && names(song).some((n) => who.has(n))
    && song.duration > 0 && (!clip.duration || (song.duration <= clip.duration + 30 && song.duration >= clip.duration * 0.55))
}

/** "main artist|title|version", the same for every upload of one recording. */
export function songKey(t: { title: string; artist: string }): string {
  const { core, versions } = titleOf(t)
  return `${names(t)[0] ?? ''}|${core || t.title}|${versions}`
}

/** The songs of `list` that are neither in `have` nor earlier in `list`. Same id, or same song and length (an artist
 *  has several "Intro"). A file on this PC and the stream of the same song are two different things. */
export function once<T extends Song>(list: T[], have: Song[] = []): T[] {
  const ids = new Set<string>()
  const lengths = new Map<string, number[]>()
  const isNew = (t: Song) => {
    const key = `${songKey(t)}|${t.thumbnail?.startsWith('zsa://') ? 'file' : ''}`
    const known = lengths.get(key)
    const copy = ids.has(t.id) || known?.some((d) => !d || !t.duration || Math.abs(d - t.duration) <= 8)
    ids.add(t.id)
    if (!copy) lengths.set(key, [...(known ?? []), t.duration])
    return !copy
  }
  have.forEach(isNew)
  return list.filter(isNew)
}

/** Search results: each song once, the official takes first. Asking for a remix or a live changes nothing. */
export function official<T extends Song>(query: string, list: T[]): T[] {
  const songs = once(list)
  if (isTake(query) || /\b(live|acoustic|acoustique|concert|cover)\b/i.test(query)) return songs
  return [...songs.filter((t) => !isTake(t.title)), ...songs.filter((t) => isTake(t.title))]
}
