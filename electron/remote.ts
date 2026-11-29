// Phone remote: a small page served on the local network (same Wi-Fi). Every request must carry the secret key
// from the QR code; the server listens on the LAN address only and stops when the remote is turned off.
import http from 'http'
import os from 'os'
import crypto from 'crypto'

const COMMANDS = ['toggle', 'next', 'previous', 'volup', 'voldown']
const PORT = 39127 // fixed so the phone's bookmark keeps working; a free one is picked if it's taken

let server: http.Server | null = null
let url: string | null = null

/** First private IPv4 address of this PC (192.168.x.x, 10.x.x.x, 172.16-31.x.x). */
export function lanAddress(): string | null {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) return a.address
    }
  }
  return null
}

const sameKey = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))

export function start(key: string, state: () => object | null, command: (cmd: string) => void): Promise<string | null> {
  if (server) return Promise.resolve(url)
  const ip = lanAddress()
  if (!ip || key.length < 32) return Promise.resolve(null)
  const headers = {
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer', // the page URL holds the key: never send it to the cover image hosts
    'X-Content-Type-Options': 'nosniff',
  }
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://zsound')
    if (!sameKey(u.searchParams.get('k') ?? '', key)) {
      res.writeHead(403, headers).end()
      return
    }
    if (req.method === 'GET' && u.pathname === '/') {
      res.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; img-src https:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'" })
      res.end(PAGE)
    } else if (req.method === 'GET' && u.pathname === '/state') {
      res.writeHead(200, { ...headers, 'Content-Type': 'application/json' })
      res.end(JSON.stringify(state()))
    } else if (req.method === 'POST' && u.pathname === '/cmd' && COMMANDS.includes(u.searchParams.get('c') ?? '')) {
      command(u.searchParams.get('c')!)
      res.writeHead(204, headers).end()
    } else {
      res.writeHead(404, headers).end()
    }
  })
  return new Promise((resolve) => {
    const listen = (port: number) => srv.listen(port, ip)
    srv.once('listening', () => {
      server = srv
      url = `http://${ip}:${(srv.address() as { port: number }).port}/?k=${key}`
      resolve(url)
    })
    srv.on('error', (e: NodeJS.ErrnoException) => {
      if (e.code === 'EADDRINUSE' && !server) listen(0)
      else if (!server) resolve(null)
    })
    listen(PORT)
  })
}

export function stop() {
  server?.close()
  server = null
  url = null
}

// The remote itself: liquid glass, ZS blue, big touch targets. Polls the state once a second.
const PAGE = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="referrer" content="no-referrer"><meta name="theme-color" content="#05070d"><title>Zsound</title>
<style>
*{box-sizing:border-box;margin:0;-webkit-tap-highlight-color:transparent}
body{min-height:100vh;font-family:-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif;color:#e3e9f6;background:#05070d;display:flex;align-items:center;justify-content:center;overflow:hidden}
#bg{position:fixed;inset:-20%;background-size:cover;background-position:center;filter:blur(60px) saturate(1.4);opacity:.5}
.card{position:relative;width:min(92vw,420px);padding:26px;border-radius:32px;background:linear-gradient(180deg,rgba(255,255,255,.12),rgba(255,255,255,.04) 60%,rgba(42,91,240,.08)),rgba(10,14,28,.45);backdrop-filter:blur(26px) saturate(1.8);-webkit-backdrop-filter:blur(26px) saturate(1.8);box-shadow:inset 0 1px 0 rgba(255,255,255,.2),inset 0 0 0 1px rgba(255,255,255,.07),0 30px 80px rgba(0,0,0,.55)}
.mark{font-weight:800;letter-spacing:-.04em;font-size:18px;background:linear-gradient(135deg,#c3d3ff,#2f5cf0);-webkit-background-clip:text;color:transparent}
img{display:block;width:100%;aspect-ratio:1;object-fit:cover;border-radius:22px;margin:16px 0 18px;background:#0b1020}
h1{font-size:22px;letter-spacing:-.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
p{color:#8b95ab;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bar{height:4px;border-radius:4px;background:rgba(255,255,255,.12);margin:18px 0 6px;overflow:hidden}.bar i{display:block;height:100%;background:#8fb0ff;width:0}
.row{display:flex;align-items:center;justify-content:space-between;margin-top:14px}
button{border:0;background:none;color:#e3e9f6;width:64px;height:64px;border-radius:50%;display:grid;place-items:center}
button:active{transform:scale(.92)}
.play{width:78px;height:78px;background:radial-gradient(120% 90% at 50% 0%,rgba(255,255,255,.35),transparent 55%),linear-gradient(180deg,#4675ff,#2147d6);box-shadow:inset 0 1px 0 rgba(255,255,255,.4),0 10px 30px rgba(42,91,240,.45)}
.vol{width:48px;height:48px;font-size:26px;color:#8b95ab}
svg{fill:currentColor}
</style></head><body><div id="bg"></div><div class="card">
<div class="mark">Zsound</div><img id="cover" alt=""><h1 id="t">…</h1><p id="a"></p><div class="bar"><i id="p"></i></div>
<div class="row"><button class="vol" data-c="voldown" aria-label="Volume -">−</button>
<button data-c="previous" aria-label="Précédent"><svg width="30" height="30" viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg></button>
<button class="play" data-c="toggle" aria-label="Lecture"><svg id="pp" width="34" height="34" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></button>
<button data-c="next" aria-label="Suivant"><svg width="30" height="30" viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg></button>
<button class="vol" data-c="volup" aria-label="Volume +">+</button></div></div>
<script>
const k=new URLSearchParams(location.search).get('k');const $=(i)=>document.getElementById(i)
const PLAY='M8 5v14l11-7z',PAUSE='M7 5h4v14H7zM13 5h4v14h-4z'
document.querySelectorAll('[data-c]').forEach((b)=>b.onclick=()=>fetch('/cmd?k='+k+'&c='+b.dataset.c,{method:'POST'}).then(tick))
let cover=''
async function tick(){try{const s=await (await fetch('/state?k='+k)).json();if(!s){$('t').textContent='Rien en lecture';$('a').textContent='';return}
$('t').textContent=s.title;$('a').textContent=s.artist
const big=(s.thumbnail||'').replace(/=w\\d+-h\\d+/,'=w800-h800');if(big!==cover){cover=big;$('cover').src=big;$('bg').style.backgroundImage='url("'+big+'")'}
$('pp').firstElementChild.setAttribute('d',s.playing?PAUSE:PLAY);$('p').style.width=(s.duration?Math.min(100,s.position/s.duration*100):0)+'%'}catch{}}
tick();setInterval(tick,1000)
</script></body></html>`
