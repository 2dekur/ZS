// Zsound mobile: the interface. Four tabs (Accueil, Recherche, Bibliothèque, Réglages) in a floating bar, pages that
// stack on top of each tab (album, playlist, artist, genre), the mini player, the full-screen player and sheets.
import * as P from './player.js'

const { audio, state, store, on } = P
const $ = (id) => document.getElementById(id)

// --- small helpers --------------------------------------------------------------------------------------------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const fmt = (s) => {
  if (!Number.isFinite(s) || s < 0) return '0:00'
  s = Math.floor(s)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const total = (tracks) => {
  const m = Math.round(tracks.reduce((a, t) => a + (t.duration || 0), 0) / 60)
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
}
const sized = (url, px) => String(url ?? '').replace(/=w\d+-h\d+/, `=w${px}-h${px}`)
const img = (url, px, cls = '') => (url ? `<img class="${cls}" src="${esc(sized(url, px))}" loading="lazy" decoding="async" alt="">` : `<i class="ph ${cls}"></i>`)
const KIND = { album: 'Album', playlist: 'Playlist', artist: 'Artiste', song: 'Titre', local: 'Ta playlist' }
// "Album • 2013" already says what it is: only prefix the kind when the subtitle does not.
const describe = (c) => (c.subtitle?.startsWith(KIND[c.kind]) ? c.subtitle : [KIND[c.kind], c.subtitle].filter(Boolean).join(' · '))

let toastTimer
function toast(msg) {
  const t = $('toast')
  t.textContent = msg
  t.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400)
}
on('error', toast)

// GET a Function, cached in memory for the session (pages reopen instantly).
const cache = new Map()
function api(path) {
  if (!cache.has(path)) {
    const p = fetch(path).then((r) => { if (!r.ok) throw new Error(r.status); return r.json() })
    p.catch(() => cache.delete(path))
    cache.set(path, p)
  }
  return cache.get(path)
}

const I = {
  home: '<svg viewBox="0 0 24 24"><path d="M3.5 10.5 12 3.5l8.5 7V20a1 1 0 0 1-1 1H15v-6.5H9V21H4.5a1 1 0 0 1-1-1Z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  library: '<svg viewBox="0 0 24 24"><path d="M5 3.5v17M10 3.5v17M15 4.5l4.5 15.5"/></svg>',
  settings: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>',
  play: '<svg viewBox="0 0 24 24" class="fill"><path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l12-7.2a1 1 0 0 0 0-1.72l-12-7.2A1 1 0 0 0 7 4.8Z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" class="fill"><rect x="5.5" y="4" width="4.5" height="16" rx="1.4"/><rect x="14" y="4" width="4.5" height="16" rx="1.4"/></svg>',
  next: '<svg viewBox="0 0 24 24" class="fill"><path d="M5 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.8l-10-6.5A1 1 0 0 0 5 5.5Z"/><rect x="17.5" y="5" width="2.5" height="14" rx="1.2"/></svg>',
  prev: '<svg viewBox="0 0 24 24" class="fill"><path d="M19 5.5v13a1 1 0 0 1-1.5.9l-10-6.5a1 1 0 0 1 0-1.8l10-6.5a1 1 0 0 1 1.5.9Z"/><rect x="4" y="5" width="2.5" height="14" rx="1.2"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.6-7.5-10.4A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.7c0 5.8-7.5 10.4-7.5 10.4Z"/></svg>',
  heartFull: '<svg viewBox="0 0 24 24" class="fill"><path d="M12 20.5s-7.5-4.6-7.5-10.4A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.7c0 5.8-7.5 10.4-7.5 10.4Z"/></svg>',
  more: '<svg viewBox="0 0 24 24" class="fill"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="m15 5-7 7 7 7"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  chevron: '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24"><path d="M16 4h4v4M4 20 20 4M20 16v4h-4M15 15l5 5M4 4l5 5"/></svg>',
  repeat: '<svg viewBox="0 0 24 24"><path d="M17 2.5 20.5 6 17 9.5"/><path d="M3.5 12V10a4 4 0 0 1 4-4h13"/><path d="M7 21.5 3.5 18 7 14.5"/><path d="M20.5 12v2a4 4 0 0 1-4 4h-13"/></svg>',
  queue: '<svg viewBox="0 0 24 24"><path d="M4 6h11M4 12h11M4 18h7M17.5 14.5v6M14.5 17.5h6"/></svg>',
  lyrics: '<svg viewBox="0 0 24 24"><path d="M4.5 18.5V7a3 3 0 0 1 3-3h9a3 3 0 0 1 3 3v6.5a3 3 0 0 1-3 3H9Z"/><path d="M8.5 9h7M8.5 12.5h4.5"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  radio: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="2"/><path d="M8.2 8.2a5.4 5.4 0 0 0 0 7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6M5.3 5.3a9.5 9.5 0 0 0 0 13.4M18.7 5.3a9.5 9.5 0 0 1 0 13.4"/></svg>',
  next2: '<svg viewBox="0 0 24 24"><path d="M4 7h10M4 12h10M4 17h6M16 14l4 3-4 3Z"/></svg>',
  album: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/></svg>',
  person: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16Z"/></svg>',
  share: '<svg viewBox="0 0 24 24" class="inline"><path d="M12 3.5v12M7.5 8 12 3.5 16.5 8"/><path d="M6 12H5a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7a1 1 0 0 0-1-1h-1"/></svg>',
  addlist: '<svg viewBox="0 0 24 24"><path d="M4 6h10M4 11h10M4 16h6M17 13v8M13 17h8"/></svg>',
  sparkle: '<svg viewBox="0 0 24 24" class="inline"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/></svg>',
}
const EQ = '<span class="eq"><i></i><i></i><i></i></span>'

// --- library (kept on the phone, no account) ----------------------------------------------------------------------
const lib = {
  likes: store.get('zs.likes', []), // tracks, newest first
  recents: store.get('zs.recents', []), // tracks played, newest first
  recentCols: store.get('zs.recentCols', []), // albums, playlists, artists played from, for the home quick grid
  playlists: store.get('zs.playlists', []), // { id, kind: 'local', title, tracks, created }
  saved: store.get('zs.saved', []), // albums, playlists and artists you follow
  searches: store.get('zs.searches', []),
}
const saveLib = (k) => store.set(`zs.${k}`, lib[k])
const slim = (t) => ({ id: t.id, title: t.title, artist: t.artist, artistId: t.artistId, album: t.album, albumId: t.albumId, duration: t.duration, thumbnail: t.thumbnail })
const colOf = (c) => ({ id: c.id, kind: c.kind, title: c.title, subtitle: c.subtitle ?? '', thumbnail: c.thumbnail ?? '' })

const isLiked = (id) => lib.likes.some((t) => t.id === id)
function toggleLike(t) {
  if (isLiked(t.id)) {
    lib.likes = lib.likes.filter((x) => x.id !== t.id)
    toast('Retiré des titres likés')
  } else {
    lib.likes.unshift(slim(t))
    toast('Ajouté aux titres likés')
  }
  saveLib('likes')
  homeDirty = true
  refreshLikes()
}
const isSaved = (id) => lib.saved.some((c) => c.id === id)
function toggleSave(c) {
  if (isSaved(c.id)) {
    lib.saved = lib.saved.filter((x) => x.id !== c.id)
    toast(c.kind === 'artist' ? 'Tu ne suis plus cet artiste' : 'Retiré de ta bibliothèque')
  } else {
    lib.saved.unshift(colOf(c))
    toast(c.kind === 'artist' ? 'Artiste suivi' : 'Ajouté à ta bibliothèque')
  }
  saveLib('saved')
  for (const b of document.querySelectorAll(`[data-act="save"][data-id="${CSS.escape(c.id)}"]`)) b.classList.toggle('on', isSaved(c.id))
  rerender('library')
}
function rememberCol(c) {
  if (!c?.id || c.kind === 'radio') return
  lib.recentCols = [colOf(c), ...lib.recentCols.filter((x) => x.id !== c.id)].slice(0, 12)
  saveLib('recentCols')
}
on('track', (t) => {
  if (!t) return
  lib.recents = [slim(t), ...lib.recents.filter((x) => x.id !== t.id)].slice(0, 100)
  saveLib('recents')
  homeDirty = true
})

function newPlaylist(firstTrack = null) {
  const title = prompt('Nom de la playlist', `Ma playlist n° ${lib.playlists.length + 1}`)?.trim()
  if (!title) return null
  const pl = { id: `zs-${Date.now().toString(36)}`, kind: 'local', title, tracks: firstTrack ? [slim(firstTrack)] : [], created: Date.now() }
  lib.playlists.unshift(pl)
  saveLib('playlists')
  rerender('library')
  toast(firstTrack ? `Ajouté à « ${title} »` : `Playlist « ${title} » créée`)
  return pl
}
function addToPlaylist(pl, t) {
  if (pl.tracks.some((x) => x.id === t.id)) return toast(`Déjà dans « ${pl.title} »`)
  pl.tracks.push(slim(t))
  saveLib('playlists')
  rerender('library')
  toast(`Ajouté à « ${pl.title} »`)
}

// --- references from markup to data -------------------------------------------------------------------------------
// Each page (and the sheet) keeps the objects its buttons point to; markup carries their index (data-r, data-l).
function refs(el) {
  el._refs = []
  return (obj) => el._refs.push(obj) - 1
}
const refOf = (node, attr = 'r') => node.closest('[data-scope]')?._refs?.[Number(node.dataset[attr])]

const trackRow = (t, L, i, { num = false } = {}) => `
  <div class="row${t.id === P.current()?.id ? ' current' : ''}" data-act="play" data-l="${L}" data-i="${i}" data-id="${esc(t.id)}">
    ${num ? `<span class="num">${i + 1}</span>` : img(t.thumbnail, 120, 'thumb')}
    <div class="text"><b>${esc(t.title)}</b><span>${esc(t.artist)}${t.duration && num ? ` · ${fmt(t.duration)}` : ''}</span></div>
    ${EQ}
    <button class="more" data-act="menu" data-l="${L}" data-i="${i}" aria-label="Plus d'options">${I.more}</button>
  </div>`

const colRow = (c, r, sub = '') => `
  <button class="row" data-act="open" data-r="${r}">
    ${img(c.thumbnail, 120, `thumb${c.kind === 'artist' ? ' round' : ''}`)}
    <div class="text"><b>${esc(c.title)}</b><span>${esc(sub || describe(c))}</span></div>
    <i class="go">${I.chevron}</i>
  </button>`

const trackCard = (t, L, i) => `
  <button class="card" data-act="play" data-l="${L}" data-i="${i}" data-id="${esc(t.id)}">
    <span class="art">${img(t.thumbnail, 300)}<i class="card-play">${I.play}</i></span>
    <b>${esc(t.title)}</b><span>${esc(t.artist)}</span>
  </button>`

const colCard = (c, r) => `
  <button class="card${c.kind === 'artist' ? ' round' : ''}" data-act="open" data-r="${r}">
    <span class="art">${img(c.thumbnail, 300)}</span>
    <b>${esc(c.title)}</b><span>${esc(c.kind === 'artist' ? 'Artiste' : c.subtitle)}</span>
  </button>`

function shelf(s, r) {
  const L = s.tracks.length ? r({ tracks: s.tracks, source: { title: s.title, kind: 'shelf' } }) : -1
  return `<section class="shelf"><h2>${esc(s.title)}</h2><div class="hscroll">
    ${s.tracks.map((t, i) => trackCard(t, L, i)).join('')}
    ${s.collections.map((c) => colCard(c, r(c))).join('')}
  </div></section>`
}

const skeletonRows = (n = 6) => `<div class="skel-list">${'<i class="skel row-skel"></i>'.repeat(n)}</div>`
const skeletonShelf = () => `<section class="shelf"><i class="skel skel-title"></i><div class="hscroll">${'<i class="skel card-skel"></i>'.repeat(4)}</div></section>`
const failed = (retry) => `<div class="empty"><p>Impossible de charger. Vérifie ta connexion.</p><button class="pill" data-act="${retry}">Réessayer</button></div>`

// --- navigation: tabs, each with a stack of pages -------------------------------------------------------------------
const TABS = ['home', 'search', 'library', 'settings']
const stacks = Object.fromEntries(TABS.map((t) => [t, []]))
const roots = {}
let tab = null
let ignorePop = 0
let homeDirty = false // recents or likes changed while another tab was open

function makePage(tabName) {
  const el = document.createElement('div')
  el.className = 'page'
  el.dataset.scope = ''
  $(`tab-${tabName}`).append(el)
  el.addEventListener('scroll', () => el.classList.toggle('scrolled', el.scrollTop > 40), { passive: true })
  return el
}

function switchTab(name) {
  if (name === tab) {
    const st = stacks[tab]
    if (st.length > 1) {
      const n = st.length - 1
      while (st.length > 1) popPage(false)
      ignorePop++
      history.go(-n)
    } else st[0]?.scrollTo({ top: 0, behavior: 'smooth' })
    return
  }
  tab = name
  if (name === 'home' && homeDirty) { homeDirty = false; rerender('home') }
  for (const t of TABS) $(`tab-${t}`).hidden = t !== name
  document.querySelector('.tabbar').style.setProperty('--i', TABS.indexOf(name))
  for (const b of document.querySelectorAll('.tabbar button')) b.classList.toggle('on', b.dataset.tab === name)
  if (!stacks[name].length) {
    const el = makePage(name)
    stacks[name].push(el)
    roots[name](el)
  }
}

/** Opens a page on top of the current tab. */
function pushPage(render, title = '') {
  const st = stacks[tab]
  const el = makePage(tab)
  el.classList.add('sub', 'enter')
  el.innerHTML = `<header class="pagebar"><button class="icon-btn" data-act="back" aria-label="Retour">${I.back}</button><span class="pagebar-title">${esc(title)}</span><span class="pagebar-end"></span></header><div class="page-body"></div>`
  st.at(-1)?.classList.add('under')
  st.push(el)
  el.addEventListener('animationend', () => el.classList.remove('enter'), { once: true })
  render(el.querySelector('.page-body'), el)
  history.pushState({ zs: st.length }, '')
}

function popPage(viaHistory = true) {
  const st = stacks[tab]
  if (st.length < 2) return
  const el = st.pop()
  st.at(-1).classList.remove('under')
  el.classList.add('leave')
  setTimeout(() => el.remove(), 280)
  if (viaHistory) { ignorePop++; history.back() }
}
window.addEventListener('popstate', () => {
  if (ignorePop) { ignorePop--; return }
  if ($('full').classList.contains('open')) return openFull(false)
  if (!closeSheet()) popPage(false)
})

// Swipe from the left edge to go back, like iOS.
let edge = null
document.addEventListener('touchstart', (e) => {
  const st = stacks[tab]
  if (st.length < 2 || e.touches[0].clientX > 24 || $('full').classList.contains('open') || sheetKind) return
  edge = { x: e.touches[0].clientX, el: st.at(-1), dx: 0 }
}, { passive: true })
document.addEventListener('touchmove', (e) => {
  if (!edge) return
  edge.dx = Math.max(0, e.touches[0].clientX - edge.x)
  edge.el.style.transform = `translateX(${edge.dx}px)`
}, { passive: true })
document.addEventListener('touchend', () => {
  if (!edge) return
  const { el, dx } = edge
  edge = null
  el.style.transform = ''
  if (dx > 90) popPage()
})

function rerender(name) {
  const root = stacks[name][0]
  if (!root) return
  const y = root.scrollTop
  roots[name](root)
  root.scrollTop = y
}

/** Opens what an item points to: album, playlist, artist, genre, your playlist, liked songs or history. */
function open(c) {
  if (!c) return
  if (c.kind === 'artist') return pushPage((body, page) => renderArtist(body, page, c), c.title)
  if (c.kind === 'mood') return pushPage((body, page) => renderMood(body, page, c), c.title)
  if (c.kind === 'local' || c.kind === 'liked' || c.kind === 'recent') return pushPage((body, page) => renderLocal(body, page, c), c.title)
  if (c.kind === 'album' || c.kind === 'playlist') return pushPage((body, page) => renderCollection(body, page, c), c.title)
}

// --- Accueil --------------------------------------------------------------------------------------------------------
function greeting() {
  const h = new Date().getHours()
  return h < 5 ? 'Bonne nuit' : h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir'
}

roots.home = (el) => {
  const r = refs(el)
  const quick = [
    ...(lib.likes.length ? [{ id: 'liked', kind: 'liked', title: 'Titres likés' }] : []),
    ...lib.recentCols,
  ].slice(0, 6)
  const welcome = !lib.recents.length && !lib.likes.length
  el.innerHTML = `
    <header class="hero-title"><h1>${greeting()}</h1></header>
    ${welcome ? `<div class="welcome">
      <b>Bienvenue sur Zsound</b>
      <p>Cherche un titre ou explore les genres, puis appuie sur ♥ pour garder ce que tu aimes.</p>
      <button class="pill accent" data-act="tab" data-tab="search">${I.search} Rechercher</button>
    </div>` : ''}
    ${quick.length ? `<div class="quick">${quick.map((c) => `
      <button class="quick-item" data-act="open" data-r="${r(c)}">
        ${c.kind === 'liked' ? `<i class="liked-art">${I.heartFull}</i>` : img(c.thumbnail, 120, c.kind === 'artist' ? 'round' : '')}
        <b>${esc(c.title)}</b>
      </button>`).join('')}</div>` : ''}
    <div class="home-recents"></div>
    <div class="home-free"></div>
    <div class="home-foryou"></div>
    <div class="home-shelves">${skeletonShelf()}${skeletonShelf()}</div>`

  if (lib.recents.length) {
    const recents = lib.recents.slice(0, 20)
    const L = r({ tracks: recents, source: { title: 'Écoutés récemment', kind: 'recent', id: 'recent' } })
    el.querySelector('.home-recents').innerHTML = `<section class="shelf"><h2>Écoutés récemment</h2><div class="hscroll">${recents.map((t, i) => trackCard(t, L, i)).join('')}</div></section>`
    const seed = lib.recents[0]
    api(`/api/radio?id=${encodeURIComponent(seed.id)}`).then((tracks) => {
      if (tracks.length) el.querySelector('.home-foryou').innerHTML = shelf({ title: `Parce que tu as écouté ${seed.title}`, tracks: tracks.slice(0, 20), collections: [] }, r)
    }).catch(() => {})
  }
  api('/api/trending').then((tracks) => {
    if (tracks.length) el.querySelector('.home-free').innerHTML = shelf({ title: 'En écoute complète sur Audius', tracks: tracks.slice(0, 30), collections: [] }, r)
  }).catch(() => {})
  api('/api/home')
    .then((shelves) => { el.querySelector('.home-shelves').innerHTML = shelves.map((s) => shelf(s, r)).join('') })
    .catch(() => { el.querySelector('.home-shelves').innerHTML = failed('reload-home') })
}

// --- Recherche ------------------------------------------------------------------------------------------------------
let query = ''
let filter = 'all'
roots.search = (el) => {
  el.innerHTML = `
    <header class="hero-title"><h1>Recherche</h1></header>
    <form class="searchbar" id="search-form" role="search">
      <label class="field">${I.search}<input id="q" type="search" placeholder="Que veux-tu écouter ?" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"><button type="button" class="clear" id="q-clear" aria-label="Effacer le texte">${I.close}</button></label>
      <button type="button" class="cancel" id="q-cancel">Annuler</button>
    </form>
    <div class="search-body"></div>`
  const input = el.querySelector('#q')
  let t
  input.addEventListener('focus', () => el.classList.add('typing'))
  input.addEventListener('blur', () => el.classList.toggle('typing', !!input.value))
  input.addEventListener('input', () => {
    clearTimeout(t)
    const v = input.value.trim()
    if (!v) return searchIdle(el)
    t = setTimeout(() => suggest(el, v), 300)
  })
  el.querySelector('#search-form').addEventListener('submit', (e) => {
    e.preventDefault()
    runSearch(el, input.value)
    input.blur()
  })
  el.querySelector('#q-clear').addEventListener('click', (e) => { e.preventDefault(); clearTimeout(t); input.value = ''; searchIdle(el); input.focus() })
  el.querySelector('#q-cancel').addEventListener('click', () => { input.value = ''; input.blur(); el.classList.remove('typing'); searchIdle(el) })
  searchIdle(el)
}

function searchIdle(el) {
  query = ''
  const r = refs(el)
  const body = el.querySelector('.search-body')
  body.innerHTML = `
    ${lib.searches.length ? `<section class="block"><div class="block-head"><h2>Recherches récentes</h2><button class="link" data-act="clear-searches">Effacer</button></div>
      <div class="chips wrap">${lib.searches.map((s) => `<button class="chip" data-act="search-for" data-q="${esc(s)}">${esc(s)}</button>`).join('')}</div></section>` : ''}
    <div class="moods-box"><section class="block"><i class="skel skel-title"></i><div class="moods">${'<i class="skel mood-skel"></i>'.repeat(6)}</div></section></div>`
  api('/api/moods').then((groups) => {
    const box = body.querySelector('.moods-box')
    if (!box) return
    box.innerHTML = groups.map((g) => `<section class="block"><h2>${esc(g.title)}</h2><div class="moods">
      ${g.items.map((m) => `<button class="mood" data-act="open" data-r="${r({ kind: 'mood', title: m.title, params: m.params, color: m.color })}" data-params="${esc(m.params)}" style="--c:${esc(m.color)}"><span>${esc(m.title)}</span></button>`).join('')}
    </div></section>`).join('')
    for (const tile of box.querySelectorAll('.mood')) moodObserver.observe(tile)
  }).catch(() => { const box = body.querySelector('.moods-box'); if (box) box.innerHTML = '' })
}

// Tile pictures: the first cover of each genre, loaded as tiles come on screen, at most 4 at once, kept 7 days.
const COVERS_KEY = 'zs.moodCovers'
const covers = store.get(COVERS_KEY, {})
let coverRunning = 0
const coverWaiting = []
const moodObserver = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue
    moodObserver.unobserve(e.target)
    const tile = e.target
    const p = tile.dataset.params
    const hit = covers[p]
    if (hit && Date.now() - hit.at < 7 * 86_400_000) { paintMood(tile, hit.url); continue }
    const go = async () => {
      coverRunning++
      try {
        const { url } = await api(`/api/moodcover?params=${encodeURIComponent(p)}`)
        if (url) { covers[p] = { url, at: Date.now() }; store.set(COVERS_KEY, covers); paintMood(tile, url) }
      } catch { /* the tile keeps its colour */ } finally {
        coverRunning--
        coverWaiting.shift()?.()
      }
    }
    coverRunning < 4 ? go() : coverWaiting.push(go)
  }
}, { rootMargin: '200px' })
function paintMood(tile, url) {
  if (!tile.querySelector('img')) tile.insertAdjacentHTML('afterbegin', `<img src="${esc(sized(url, 240))}" alt="" decoding="async">`)
}

async function suggest(el, v) {
  const body = el.querySelector('.search-body')
  try {
    const list = await api(`/api/suggest?q=${encodeURIComponent(v)}`)
    if (el.querySelector('#q').value.trim() !== v) return
    body.innerHTML = `<div class="suggest">${[v, ...list.filter((s) => s.toLowerCase() !== v.toLowerCase())].slice(0, 7).map((s) => `
      <button class="sugg" data-act="search-for" data-q="${esc(s)}">${I.search}<span>${esc(s)}</span></button>`).join('')}</div>`
  } catch { /* keep what is shown */ }
}

async function runSearch(el, q) {
  q = q.trim()
  if (!q) return
  query = q
  filter = 'all'
  el.querySelector('#q').value = q
  el.classList.add('typing')
  lib.searches = [q, ...lib.searches.filter((s) => s.toLowerCase() !== q.toLowerCase())].slice(0, 8)
  saveLib('searches')
  const body = el.querySelector('.search-body')
  body.innerHTML = skeletonRows(8)
  try {
    const res = await api(`/api/search?q=${encodeURIComponent(q)}`)
    if (query !== q) return
    el._res = res
    drawResults(el)
  } catch {
    if (query === q) body.innerHTML = failed('retry-search')
  }
}

function drawResults(el) {
  const res = el._res
  const r = refs(el)
  const body = el.querySelector('.search-body')
  const L = r({ tracks: res.songs, source: { title: `Recherche « ${query} »`, kind: 'search' } })
  const chips = [['all', 'Tout'], ['free', 'Écoute complète'], ['songs', 'Titres'], ['artists', 'Artistes'], ['albums', 'Albums'], ['playlists', 'Playlists']]
    .filter(([k]) => k === 'all' || res[k]?.length)
    .map(([k, label]) => `<button class="chip${filter === k ? ' on' : ''}" data-act="filter" data-f="${k}">${label}</button>`).join('')
  const F = r({ tracks: res.free ?? [], source: { title: `Audius « ${query} »`, kind: 'search' } })
  let html = ''
  if (filter === 'all') {
    if (res.free?.length) html += `<section class="block"><div class="block-head"><h2>En écoute complète sur Audius</h2>${res.free.length > 4 ? '<button class="link" data-act="filter" data-f="free">Tout voir</button>' : ''}</div>${res.free.slice(0, 4).map((t, i) => trackRow(t, F, i)).join('')}</section>`
    const top = res.top ?? res.artists[0] ?? null
    if (top) {
      html += `<section class="block"><h2>Meilleur résultat</h2>
        <button class="top-result" data-act="open" data-r="${r(top)}">
          ${img(top.thumbnail, 240, top.kind === 'artist' ? 'round' : '')}
          <b>${esc(top.title)}</b><span class="tag">${KIND[top.kind] ?? ''}</span>
        </button></section>`
    }
    if (res.songs.length) html += `<section class="block"><div class="block-head"><h2>Titres</h2>${res.songs.length > 5 ? '<button class="link" data-act="filter" data-f="songs">Tout voir</button>' : ''}</div>${res.songs.slice(0, 5).map((t, i) => trackRow(t, L, i)).join('')}</section>`
    for (const [k, title] of [['artists', 'Artistes'], ['albums', 'Albums'], ['playlists', 'Playlists']]) {
      const list = res[k].filter((c) => c.id && c.id !== top?.id)
      if (list.length) html += `<section class="shelf"><h2>${title}</h2><div class="hscroll">${list.map((c) => colCard(c, r(c))).join('')}</div></section>`
    }
  } else if (filter === 'free') {
    html = `<div class="list">${(res.free ?? []).map((t, i) => trackRow(t, F, i)).join('')}</div>`
  } else if (filter === 'songs') {
    html = `<div class="list">${res.songs.map((t, i) => trackRow(t, L, i)).join('')}</div>`
  } else {
    html = `<div class="list">${res[filter].filter((c) => c.id).map((c) => colRow(c, r(c))).join('')}</div>`
  }
  body.innerHTML = `<div class="chips sticky-chips">${chips}</div>${html || '<div class="empty"><p>Aucun résultat.</p></div>'}`
}

// --- Bibliothèque ---------------------------------------------------------------------------------------------------
let libFilter = 'all'
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`
roots.library = (el) => {
  const r = refs(el)
  const items = [
    ...lib.playlists.map((p) => ({ ...p, sub: `Ta playlist · ${plural(p.tracks.length, 'titre')}`, group: 'playlists' })),
    ...lib.saved.map((c) => ({ ...c, sub: c.kind === 'artist' ? 'Artiste' : describe(c), group: c.kind === 'artist' ? 'artists' : c.kind === 'album' ? 'albums' : 'playlists' })),
  ].filter((c) => libFilter === 'all' || c.group === libFilter)
  const chips = [['all', 'Tout'], ['playlists', 'Playlists'], ['albums', 'Albums'], ['artists', 'Artistes']]
    .map(([k, label]) => `<button class="chip${libFilter === k ? ' on' : ''}" data-act="lib-filter" data-f="${k}">${label}</button>`).join('')
  el.innerHTML = `
    <header class="hero-title row-title"><h1>Bibliothèque</h1><button class="icon-btn" data-act="new-playlist" aria-label="Nouvelle playlist">${I.plus}</button></header>
    <div class="chips">${chips}</div>
    <div class="list">
      ${libFilter === 'all' || libFilter === 'playlists' ? `
      <button class="row" data-act="open" data-r="${r({ id: 'liked', kind: 'liked', title: 'Titres likés' })}">
        <i class="liked-art thumb">${I.heartFull}</i>
        <div class="text"><b>Titres likés</b><span>Playlist · ${plural(lib.likes.length, 'titre')}</span></div><i class="go">${I.chevron}</i>
      </button>` : ''}
      ${libFilter === 'all' ? `
      <button class="row" data-act="open" data-r="${r({ id: 'recent', kind: 'recent', title: 'Écoutés récemment' })}">
        <i class="liked-art thumb alt">${I.clock}</i>
        <div class="text"><b>Écoutés récemment</b><span>${plural(lib.recents.length, 'titre')}</span></div><i class="go">${I.chevron}</i>
      </button>` : ''}
      ${items.map((c) => colRow(c, r(c), c.sub)).join('')}
    </div>
    ${!lib.playlists.length && !lib.saved.length ? `<div class="empty"><p>Crée une playlist avec <b>+</b>, ou suis un artiste, un album ou une playlist pour les retrouver ici.</p></div>` : ''}`
}

// --- Réglages -------------------------------------------------------------------------------------------------------
roots.settings = (el) => {
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches
  el.innerHTML = `
    <header class="hero-title"><h1>Réglages</h1></header>
    ${standalone ? '' : `<div class="welcome install">
      <b>Installe Zsound sur ton iPhone</b>
      <p>Dans Safari, touche ${I.share} <em>Partager</em>, puis <em>Sur l'écran d'accueil</em>. Zsound s'ouvre alors en plein écran et la musique continue écran verrouillé.</p>
    </div>`}
    <section class="group">
      <p class="group-title">Lecture</p>
      <label class="option switch-row"><span><b>Lecture auto</b><small>Quand la file est finie, une radio de titres proches prend le relais.</small></span><input type="checkbox" class="switch" id="set-autoplay"${state.autoplay ? ' checked' : ''}></label>
    </section>
    <section class="group">
      <p class="group-title">Données sur ce téléphone</p>
      <button class="option danger" data-act="clear-history">${I.clock}<span><b>Effacer l'historique d'écoute</b></span></button>
      <button class="option danger" data-act="clear-searches">${I.search}<span><b>Effacer les recherches récentes</b></span></button>
    </section>
    <p class="version">Titres complets : Audius · Infos et pochettes : YouTube Music</p>
    <p class="version">Zsound v${P.VERSION}</p>`
  el.querySelector('#set-autoplay').addEventListener('change', (e) => P.setAutoplay(e.target.checked))
}

// --- pages: album / playlist ----------------------------------------------------------------------------------------
function collectionHero(c, { cover, meta, actions, artistLink = '' }) {
  return `
    <div class="col-hero">
      <div class="col-bg" style="background-image:url('${esc(sized(c.thumbnail, 120))}')"></div>
      ${cover}
      <h1>${esc(c.title)}</h1>
      ${artistLink}
      ${meta ? `<p class="col-meta">${meta}</p>` : ''}
      <div class="col-actions">${actions}</div>
    </div>`
}
const playButtons = (L) => `<span class="sp"></span>
  <button class="icon-btn round-btn" data-act="shuffle-list" data-l="${L}" aria-label="Lecture aléatoire">${I.shuffle}</button>
  <button class="play-fab" data-act="play-list" data-l="${L}" aria-label="Lecture">${I.play}</button>`

async function renderCollection(body, page, c) {
  body.innerHTML = `<div class="col-hero"><i class="skel cover-skel"></i></div>${skeletonRows(8)}`
  try {
    const d = await api(`/api/browse?id=${encodeURIComponent(c.id)}`)
    const r = refs(page)
    const col = { ...c, ...d, title: d.title || c.title, thumbnail: d.thumbnail || c.thumbnail, subtitle: d.subtitle || c.subtitle }
    page.querySelector('.pagebar-title').textContent = col.title
    const L = r({ tracks: d.tracks, source: { title: col.title, kind: col.kind, id: col.id }, col })
    const artist = d.artistId ? `<button class="col-artist" data-act="open" data-r="${r({ id: d.artistId, kind: 'artist', title: d.artist })}">${esc(d.artist)}</button>` : d.artist ? `<p class="col-artist">${esc(d.artist)}</p>` : ''
    body.innerHTML = collectionHero(col, {
      cover: img(col.thumbnail, 544, 'col-cover'),
      artistLink: artist,
      meta: [esc(d.subtitle), plural(d.tracks.length, 'titre'), total(d.tracks)].filter(Boolean).join(' · '),
      actions: `<button class="icon-btn round-btn${isSaved(col.id) ? ' on' : ''}" data-act="save" data-id="${esc(col.id)}" data-r="${r(col)}" aria-label="Ajouter à la bibliothèque">${I.heart}</button>${playButtons(L)}`,
    }) + `<div class="list">${d.tracks.map((t, i) => trackRow(t, L, i, { num: col.kind === 'album' })).join('')}</div>`
  } catch {
    body.innerHTML = failed('back')
  }
}

// --- pages: your playlists, liked songs, history --------------------------------------------------------------------
function renderLocal(body, page, c) {
  const r = refs(page)
  const pl = c.kind === 'local' ? lib.playlists.find((p) => p.id === c.id) : null
  if (c.kind === 'local' && !pl) { body.innerHTML = '<div class="empty"><p>Cette playlist a été supprimée.</p></div>'; return }
  const tracks = c.kind === 'liked' ? lib.likes : c.kind === 'recent' ? lib.recents : pl.tracks
  const title = pl?.title ?? c.title
  const L = r({ tracks, source: { title, kind: c.kind, id: c.id }, playlist: pl })
  const art = c.kind === 'liked' ? `<i class="liked-art col-cover">${I.heartFull}</i>`
    : c.kind === 'recent' ? `<i class="liked-art col-cover alt">${I.clock}</i>`
    : tracks.length >= 4 ? `<span class="mosaic col-cover">${tracks.slice(0, 4).map((t) => img(t.thumbnail, 200)).join('')}</span>`
    : tracks[0] ? img(tracks[0].thumbnail, 544, 'col-cover') : `<i class="liked-art col-cover alt">${I.library}</i>`
  page.querySelector('.pagebar-title').textContent = title
  page.querySelector('.pagebar-end').innerHTML = pl ? `<button class="icon-btn" data-act="playlist-menu" data-r="${r(pl)}" aria-label="Options de la playlist">${I.more}</button>`
    : c.kind === 'recent' && tracks.length ? '<button class="link" data-act="clear-history">Effacer</button>' : ''
  body.innerHTML = collectionHero({ title, thumbnail: tracks[0]?.thumbnail ?? '' }, {
    cover: art,
    meta: tracks.length ? `${plural(tracks.length, 'titre')} · ${total(tracks)}` : '',
    actions: tracks.length ? playButtons(L) : '',
  }) + `<div class="list">${tracks.map((t, i) => trackRow(t, L, i)).join('')}</div>
    ${tracks.length ? '' : `<div class="empty"><p>${c.kind === 'liked' ? 'Appuie sur ♥ dans le lecteur pour garder un titre ici.' : c.kind === 'recent' ? 'Rien écouté pour l’instant.' : 'Ajoute des titres avec ⋯ puis « Ajouter à une playlist ».'}</p></div>`}`
}

// --- pages: artist --------------------------------------------------------------------------------------------------
async function renderArtist(body, page, c) {
  page.classList.add('artist-page')
  body.innerHTML = `<div class="artist-hero"><i class="skel"></i></div>${skeletonRows(5)}`
  try {
    const a = await api(`/api/artist?id=${encodeURIComponent(c.id)}`)
    const r = refs(page)
    const col = { id: a.id, kind: 'artist', title: a.name, thumbnail: a.thumbnail, subtitle: '' }
    page.querySelector('.pagebar-title').textContent = a.name
    const L = r({ tracks: a.topSongs, source: { title: a.name, kind: 'artist', id: a.id }, col })
    const subs = a.subtitle && /\d/.test(a.subtitle) && !/abonn/i.test(a.subtitle) ? `${a.subtitle} abonnés` : a.subtitle
    body.innerHTML = `
      <div class="artist-hero">
        ${a.thumbnail ? `<img src="${esc(a.thumbnail)}" alt="" decoding="async">` : ''}
        <div class="artist-name"><h1>${esc(a.name)}</h1>${subs ? `<p>${esc(subs)}</p>` : ''}</div>
      </div>
      <div class="col-actions artist-actions">
        <button class="pill follow${isSaved(a.id) ? ' on' : ''}" data-act="save" data-id="${esc(a.id)}" data-r="${r(col)}"><span class="when-off">Suivre</span><span class="when-on">Suivi</span></button>
        ${a.radio ? `<button class="pill" data-act="artist-radio" data-r="${r({ ...a.radio, name: a.name })}">${I.radio}Radio</button>` : ''}
        ${a.topSongs.length ? playButtons(L) : ''}
      </div>
      ${a.topSongs.length ? `<section class="block"><h2>Populaires</h2>${a.topSongs.map((t, i) => trackRow(t, L, i)).join('')}</section>` : ''}
      ${a.shelves.map((s) => shelf(s, r)).join('')}`
  } catch {
    body.innerHTML = failed('back')
  }
}

// --- pages: genre / mood --------------------------------------------------------------------------------------------
async function renderMood(body, page, c) {
  const head = `<header class="mood-head" style="--c:${esc(c.color)}"><h1>${esc(c.title)}</h1></header>`
  body.innerHTML = head + skeletonShelf() + skeletonShelf()
  try {
    const shelves = await api(`/api/mood?params=${encodeURIComponent(c.params)}`)
    const r = refs(page)
    body.innerHTML = head + shelves.map((s) => shelf(s, r)).join('')
  } catch {
    body.innerHTML = head + failed('back')
  }
}

// --- sheets (track menu, queue, add to playlist, playlist options) --------------------------------------------------
let sheetKind = null
function openSheet(kind, render) {
  const sheet = $('sheet')
  sheetKind = kind
  render(sheet.querySelector('.sheet-body'), refs(sheet))
  sheet.classList.add('open')
  $('backdrop').classList.add('open')
  sheet.setAttribute('aria-hidden', 'false')
}
function closeSheet() {
  if (!sheetKind) return false
  sheetKind = null
  $('sheet').classList.remove('open')
  $('backdrop').classList.remove('open')
  $('sheet').setAttribute('aria-hidden', 'true')
  return true
}
$('backdrop').addEventListener('click', closeSheet)

// Swipe a sheet down to close it.
{
  let y0 = null
  const sheet = $('sheet')
  sheet.addEventListener('touchstart', (e) => { if (sheet.querySelector('.sheet-body').scrollTop <= 0) y0 = e.touches[0].clientY }, { passive: true })
  sheet.addEventListener('touchmove', (e) => { if (y0 !== null) sheet.style.transform = `translateY(${Math.max(0, e.touches[0].clientY - y0)}px)` }, { passive: true })
  sheet.addEventListener('touchend', (e) => {
    if (y0 === null) return
    const dy = e.changedTouches[0].clientY - y0
    y0 = null
    sheet.style.transform = ''
    if (dy > 90) closeSheet()
  })
}

const sheetHead = (t) => `<div class="sheet-head">${img(t.thumbnail, 120, 'thumb')}<div class="text"><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></div></div>`
const action = (act, icon, label, attrs = '') => `<button class="action" data-act="${act}" ${attrs}>${icon}<span>${label}</span></button>`

function trackMenu(t, list = null) {
  openSheet('menu', (body, r) => {
    const T = r(t)
    body.innerHTML = sheetHead(t) + `<div class="actions">
      ${action('m-like', isLiked(t.id) ? I.heartFull : I.heart, isLiked(t.id) ? 'Retirer des titres likés' : 'Ajouter aux titres likés', `data-r="${T}"`)}
      ${action('m-next', I.next2, 'Lire ensuite', `data-r="${T}"`)}
      ${action('m-queue', I.queue, 'Ajouter à la file d’attente', `data-r="${T}"`)}
      ${action('m-add', I.addlist, 'Ajouter à une playlist', `data-r="${T}"`)}
      ${list?.playlist ? action('m-remove', I.trash, 'Retirer de cette playlist', `data-r="${T}" data-p="${r(list.playlist)}"`) : ''}
      ${action('m-radio', I.radio, 'Lancer la radio du titre', `data-r="${T}"`)}
      ${t.artistId ? action('m-open', I.person, 'Voir l’artiste', `data-r="${r({ id: t.artistId, kind: 'artist', title: t.artist })}"`) : ''}
      ${t.albumId ? action('m-open', I.album, 'Voir l’album', `data-r="${r({ id: t.albumId, kind: 'album', title: t.album })}"`) : ''}
    </div>`
  })
}

function playlistPicker(t) {
  openSheet('picker', (body, r) => {
    body.innerHTML = `<h3 class="sheet-title">Ajouter à une playlist</h3><div class="actions">
      ${action('m-newpl', I.plus, 'Nouvelle playlist', `data-r="${r(t)}"`)}
      ${lib.playlists.map((p) => `<button class="action" data-act="m-pick" data-r="${r(t)}" data-p="${r(p)}">${p.tracks[0] ? img(p.tracks[0].thumbnail, 80, 'mini-thumb') : I.library}<span>${esc(p.title)}<small>${plural(p.tracks.length, 'titre')}</small></span></button>`).join('')}
    </div>`
  })
}

function drawQueue(body) {
  const cur = P.current()
  const upcoming = state.queue.slice(state.index + 1)
  body.innerHTML = `
    <h3 class="sheet-title">File d’attente</h3>
    ${cur ? `<p class="q-label">En cours</p><div class="row current">${img(cur.thumbnail, 120, 'thumb')}<div class="text"><b>${esc(cur.title)}</b><span>${esc(cur.artist)}</span></div>${EQ}</div>` : ''}
    <p class="q-label">À suivre${state.source?.title ? ` · ${esc(state.source.title)}` : ''}</p>
    ${upcoming.map((t, k) => `<div class="row" data-act="q-jump" data-i="${state.index + 1 + k}">${img(t.thumbnail, 120, 'thumb')}<div class="text"><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></div>
      <button class="more" data-act="q-remove" data-i="${state.index + 1 + k}" aria-label="Retirer">${I.close}</button></div>`).join('') || '<p class="q-empty">Rien à suivre.</p>'}
    ${state.autoplay ? `<p class="q-note">${I.sparkle} Lecture auto : une radio continuera après le dernier titre.</p>` : ''}`
}
on('queue', () => { if (sheetKind === 'queue') drawQueue($('sheet').querySelector('.sheet-body')) })

function playlistMenu(pl) {
  openSheet('plmenu', (body, r) => {
    const R = r(pl)
    body.innerHTML = `<h3 class="sheet-title">${esc(pl.title)}</h3><div class="actions">
      ${action('pl-rename', I.edit, 'Renommer', `data-r="${R}"`)}
      ${action('pl-delete', I.trash, 'Supprimer la playlist', `data-r="${R}" data-danger`)}
    </div>`
  })
}

// --- one click handler for every button ----------------------------------------------------------------------------
const listOf = (node) => refOf(node, 'l')
const playFrom = (l, i, shuffle) => {
  P.playList(l.tracks, i, l.source, { shuffle })
  if (l.col) rememberCol(l.col)
}
const ACTIONS = {
  tab: (a) => switchTab(a.dataset.tab),
  back: () => popPage(),
  open: (a) => open(refOf(a)),
  play: (a) => {
    const l = listOf(a)
    const i = Number(a.dataset.i)
    if (!l) return
    if (l.tracks[i]?.id === P.current()?.id && audio.getAttribute('src')) return openFull(true)
    playFrom(l, i, false)
  },
  'play-list': (a) => playFrom(listOf(a), 0, false),
  'shuffle-list': (a) => { const l = listOf(a); playFrom(l, Math.floor(Math.random() * l.tracks.length), true) },
  menu: (a) => { const l = listOf(a); trackMenu(l.tracks[Number(a.dataset.i)], l) },
  save: (a) => toggleSave(refOf(a)),
  filter: (a) => { filter = a.dataset.f; const el = stacks.search[0]; drawResults(el); el.scrollTo({ top: 0 }) },
  'lib-filter': (a) => { libFilter = a.dataset.f; rerender('library') },
  'search-for': (a) => { switchTab('search'); runSearch(stacks.search[0], a.dataset.q) },
  'retry-search': () => runSearch(stacks.search[0], query),
  'reload-home': () => { cache.delete('/api/home'); rerender('home') },
  'clear-searches': () => {
    lib.searches = []
    saveLib('searches')
    if (stacks.search[0] && !query) searchIdle(stacks.search[0])
    toast('Recherches récentes effacées')
  },
  'clear-history': () => {
    if (!confirm('Effacer tout l’historique d’écoute de ce téléphone ?')) return
    lib.recents = []
    lib.recentCols = []
    saveLib('recents')
    saveLib('recentCols')
    rerender('home')
    rerender('library')
    toast('Historique effacé')
  },
  'new-playlist': () => { const pl = newPlaylist(); if (pl) open(pl) },
  'playlist-menu': (a) => playlistMenu(refOf(a)),
  'pl-rename': (a) => {
    const pl = refOf(a)
    closeSheet()
    const title = prompt('Nouveau nom', pl.title)?.trim()
    if (!title) return
    pl.title = title
    saveLib('playlists')
    rerender('library')
    const top = stacks[tab].at(-1)
    renderLocal(top.querySelector('.page-body'), top, pl)
  },
  'pl-delete': (a) => {
    const pl = refOf(a)
    closeSheet()
    if (!confirm(`Supprimer « ${pl.title} » ? Cette action est définitive.`)) return
    lib.playlists = lib.playlists.filter((p) => p.id !== pl.id)
    saveLib('playlists')
    popPage()
    rerender('library')
    toast('Playlist supprimée')
  },
  'artist-radio': (a) => {
    const ra = refOf(a)
    P.startRadio({ id: ra.videoId, title: ra.name }, ra.playlistId, `Radio ${ra.name}`).catch(() => toast('Radio indisponible'))
  },
  'm-like': (a) => { toggleLike(refOf(a)); closeSheet() },
  'm-next': (a) => { P.playNext(refOf(a)); closeSheet(); toast('Sera lu ensuite') },
  'm-queue': (a) => { P.addToQueue(refOf(a)); closeSheet(); toast('Ajouté à la file d’attente') },
  'm-add': (a) => playlistPicker(refOf(a)),
  'm-newpl': (a) => { const t = refOf(a); closeSheet(); newPlaylist(t) },
  'm-pick': (a) => { addToPlaylist(refOf(a, 'p'), refOf(a)); closeSheet() },
  'm-remove': (a) => {
    const t = refOf(a)
    const pl = refOf(a, 'p')
    pl.tracks = pl.tracks.filter((x) => x.id !== t.id)
    saveLib('playlists')
    closeSheet()
    const top = stacks[tab].at(-1)
    renderLocal(top.querySelector('.page-body'), top, pl)
    rerender('library')
  },
  'm-radio': (a) => { const t = refOf(a); closeSheet(); P.startRadio(t).catch(() => toast('Radio indisponible')) },
  'm-open': (a) => { const c = refOf(a); closeSheet(); openFull(false); open(c) },
  'q-jump': (a) => P.playAt(Number(a.dataset.i)),
  'q-remove': (a) => P.removeAt(Number(a.dataset.i)),
}

let suppressClick = false
document.addEventListener('click', (e) => {
  if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopPropagation(); return }
  const a = e.target.closest('[data-act]')
  if (!a || !ACTIONS[a.dataset.act]) return
  e.preventDefault()
  ACTIONS[a.dataset.act](a, e)
}, true)

// Long press on a song opens its menu.
{
  let timer = null
  let start = null
  document.addEventListener('pointerdown', (e) => {
    const row = e.target.closest('[data-act="play"]')
    if (!row || e.target.closest('.more')) return
    start = { x: e.clientX, y: e.clientY }
    timer = setTimeout(() => {
      timer = null
      const l = listOf(row)
      if (!l) return
      suppressClick = true
      navigator.vibrate?.(10)
      trackMenu(l.tracks[Number(row.dataset.i)], l)
    }, 480)
  })
  const cancel = (e) => {
    if (!timer) return
    if (e.type === 'pointermove' && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return
    clearTimeout(timer)
    timer = null
  }
  for (const ev of ['pointerup', 'pointercancel', 'pointermove']) document.addEventListener(ev, cancel, { passive: true })
  document.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-act="play"]')) e.preventDefault() })
}

// --- tab bar, mini player, full player ------------------------------------------------------------------------------
for (const b of document.querySelectorAll('.tabbar button')) b.addEventListener('click', () => switchTab(b.dataset.tab))

function openFull(open) {
  $('full').classList.toggle('open', open)
  $('full').setAttribute('aria-hidden', String(!open))
  if (open) { drawTime(); if (lyricsOn) syncLyrics(true) }
}
$('mini-open').addEventListener('click', () => openFull(true))
$('close-full').addEventListener('click', () => openFull(false))
for (const id of ['mini-play', 'play']) $(id).addEventListener('click', () => P.toggle())
$('next').addEventListener('click', P.next)
$('prev').addEventListener('click', P.prev)
$('shuffle').addEventListener('click', () => { P.setShuffle(!state.shuffle); toast(state.shuffle ? 'Lecture aléatoire activée' : 'Lecture aléatoire désactivée') })
$('repeat').addEventListener('click', () => { P.cycleRepeat(); toast({ off: 'Répétition désactivée', all: 'Répéter la file', one: 'Répéter ce titre' }[state.repeat]) })
$('open-queue').addEventListener('click', () => openSheet('queue', drawQueue))
$('full-more').addEventListener('click', () => P.current() && trackMenu(P.current()))
for (const id of ['mini-like', 'full-like']) $(id).addEventListener('click', () => P.current() && toggleLike(P.current()))
$('full-artist').addEventListener('click', () => {
  const t = P.current()
  if (!t?.artistId) return
  openFull(false)
  open({ id: t.artistId, kind: 'artist', title: t.artist })
})

// Swipe the full player down to close it.
{
  const full = $('full')
  let y0 = null
  full.addEventListener('touchstart', (e) => {
    if (e.target.closest('input, .lyrics, .controls, button')) return
    y0 = e.touches[0].clientY
  }, { passive: true })
  full.addEventListener('touchmove', (e) => {
    if (y0 === null) return
    full.style.transition = 'none'
    full.style.transform = `translateY(${Math.max(0, e.touches[0].clientY - y0)}px)`
  }, { passive: true })
  full.addEventListener('touchend', (e) => {
    if (y0 === null) return
    const dy = e.changedTouches[0].clientY - y0
    y0 = null
    full.style.transition = ''
    full.style.transform = ''
    if (dy > 110) openFull(false)
  })
}

function refreshLikes() {
  const liked = !!P.current() && isLiked(P.current().id)
  for (const id of ['mini-like', 'full-like']) {
    $(id).innerHTML = liked ? I.heartFull : I.heart
    $(id).classList.toggle('on', liked)
    $(id).setAttribute('aria-label', liked ? 'Retirer des titres likés' : 'Ajouter aux titres likés')
  }
  if (tab !== 'library') rerender('library')
}

function drawModes() {
  $('shuffle').classList.toggle('on', state.shuffle)
  $('repeat').classList.toggle('on', state.repeat !== 'off')
  $('repeat').classList.toggle('one', state.repeat === 'one')
}

on('track', (t) => {
  if (!t) return
  document.body.classList.add('has-track')
  $('mini-cover').src = sized(t.thumbnail, 120)
  $('mini-title').textContent = t.title
  $('mini-artist').textContent = t.artist
  $('full-cover').src = t.thumbnail
  $('full-bg').style.backgroundImage = `url("${sized(t.thumbnail, 120)}")`
  $('full-title').textContent = t.title
  $('full-artist').textContent = t.artist
  $('full-source').textContent = state.source?.title || 'Zsound'
  for (const row of document.querySelectorAll('[data-id]')) row.classList.toggle('current', row.dataset.id === t.id)
  refreshLikes()
  if (lyricsOn) loadLyrics(t)
  else $('lyrics').innerHTML = ''
})
on('queue', drawModes)
on('playing', (playing) => {
  document.body.classList.toggle('playing', playing)
  for (const b of document.querySelectorAll('.play-btn')) {
    b.innerHTML = playing ? I.pause : I.play
    b.setAttribute('aria-label', playing ? 'Pause' : 'Lecture')
  }
})

on('loading', (loading) => { for (const b of document.querySelectorAll('.play-btn')) b.classList.toggle('loading', loading) })

// --- progress (drawn only while the app is on screen) ---------------------------------------------------------------
let seeking = false
function drawTime() {
  if (document.hidden) return
  const d = audio.duration
  const p = Number.isFinite(d) && d > 0 ? audio.currentTime / d : 0
  $('mini-progress').style.transform = `scaleX(${p})`
  if (!$('full').classList.contains('open')) return
  if (!seeking) {
    $('seek').value = Math.round(p * 1000)
    $('seek').style.setProperty('--p', `${p * 100}%`)
  }
  $('t-now').textContent = fmt(audio.currentTime)
  $('t-left').textContent = `-${fmt((Number.isFinite(d) ? d : 0) - audio.currentTime)}`
  if (lyricsOn) syncLyrics()
}
audio.addEventListener('timeupdate', drawTime)
audio.addEventListener('durationchange', drawTime)
document.addEventListener('visibilitychange', () => { if (!document.hidden) drawTime() })
$('seek').addEventListener('input', (e) => {
  seeking = true
  const p = e.target.value / 1000
  e.target.style.setProperty('--p', `${p * 100}%`)
  $('t-now').textContent = fmt(p * (audio.duration || 0))
})
$('seek').addEventListener('change', (e) => {
  seeking = false
  if (Number.isFinite(audio.duration)) audio.currentTime = (e.target.value / 1000) * audio.duration
})

// --- lyrics (LRCLIB, called straight from Safari: it allows any origin) --------------------------------------------
let lyricsOn = false
const lyricsCache = new Map()
let lines = []
let activeLine = -1

function parseLrc(lrc) {
  const out = []
  for (const row of lrc.split(/\r?\n/)) {
    const text = row.replace(/\[[^\]]*\]/g, '').trim()
    for (const s of row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)) out.push({ time: Number(s[1]) * 60 + Number(s[2]), text })
  }
  return out.sort((a, b) => a.time - b.time)
}

function fetchLyrics(t) {
  if (lyricsCache.has(t.id)) return lyricsCache.get(t.id)
  const p = (async () => {
    const artist = t.artist.split(',')[0].trim()
    const title = t.title.replace(/\s*[([].*?[)\]]\s*/g, ' ').replace(/\s+-\s+.*$/, '').trim()
    let synced = null
    let plain = null
    try {
      const q = new URLSearchParams({ artist_name: artist, track_name: title, ...(t.duration ? { duration: String(t.duration) } : {}) })
      const r = await fetch(`https://lrclib.net/api/get?${q}`)
      if (r.ok) ({ syncedLyrics: synced, plainLyrics: plain } = await r.json())
      if (!synced) {
        const found = await (await fetch(`https://lrclib.net/api/search?${new URLSearchParams({ q: `${artist} ${title}` })}`)).json()
        const near = found.filter((f) => !t.duration || Math.abs(f.duration - t.duration) <= 4)
        synced = near.find((f) => f.syncedLyrics)?.syncedLyrics ?? null
        plain ??= near.find((f) => f.plainLyrics)?.plainLyrics ?? null
      }
    } catch { /* offline or LRCLIB down */ }
    const parsed = synced ? parseLrc(synced).filter((l) => l.text) : []
    return { synced: parsed.length ? parsed : null, plain: plain?.trim() || null }
  })()
  lyricsCache.set(t.id, p)
  return p
}

async function loadLyrics(t) {
  const box = $('lyrics')
  box.className = 'lyrics'
  box.innerHTML = '<p class="empty-line">Chargement des paroles…</p>'
  lines = []
  activeLine = -1
  const { synced, plain } = await fetchLyrics(t)
  if (P.current()?.id !== t.id) return
  if (synced) {
    lines = synced
    box.innerHTML = synced.map((l, i) => `<p data-i="${i}">${esc(l.text)}</p>`).join('')
    syncLyrics(true)
  } else if (plain) {
    box.classList.add('plain')
    box.innerHTML = plain.split(/\n/).map((l) => `<p>${esc(l) || '&nbsp;'}</p>`).join('')
  } else {
    box.innerHTML = '<p class="empty-line">Pas de paroles pour ce titre.</p>'
  }
}

function syncLyrics(force = false) {
  if (!lines.length) return
  const t = audio.currentTime + 0.25
  let i = lines.findIndex((l) => l.time > t) - 1
  if (i === -2) i = lines.length - 1
  if (i === activeLine && !force) return
  const box = $('lyrics')
  box.querySelector('p.on')?.classList.remove('on')
  activeLine = i
  const el = box.querySelector(`p[data-i="${i}"]`)
  if (!el) return
  el.classList.add('on')
  box.scrollTo({ top: el.offsetTop - box.clientHeight * 0.38, behavior: force ? 'auto' : 'smooth' })
}

$('lyrics').addEventListener('click', (e) => {
  const p = e.target.closest('p[data-i]')
  if (p) audio.currentTime = lines[Number(p.dataset.i)].time
})
$('toggle-lyrics').addEventListener('click', () => {
  lyricsOn = !lyricsOn
  $('toggle-lyrics').classList.toggle('on', lyricsOn)
  document.querySelector('.stage').classList.toggle('show-lyrics', lyricsOn)
  if (lyricsOn && P.current()) loadLyrics(P.current())
})

// --- start ----------------------------------------------------------------------------------------------------------
for (const b of document.querySelectorAll('.play-btn')) b.innerHTML = I.play
$('toggle-lyrics').innerHTML = I.lyrics
$('open-queue').innerHTML = I.queue
$('shuffle').innerHTML = `${I.shuffle}<i class="dot"></i>`
$('repeat').innerHTML = `${I.repeat}<i class="one-badge">1</i><i class="dot"></i>`
$('full-more').innerHTML = I.more
$('close-full').innerHTML = I.down
$('next').innerHTML = I.next
$('prev').innerHTML = I.prev
for (const b of document.querySelectorAll('.tabbar button')) b.insertAdjacentHTML('afterbegin', I[b.dataset.tab])
switchTab('home')
history.replaceState({ zs: 1 }, '')
P.restoreSession()
drawModes()
refreshLikes()
P.checkVersion()
