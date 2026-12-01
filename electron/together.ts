// Listen together: friends on the same Wi-Fi open a link in their browser and hear what plays here, in sync, without
// installing anything. LAN address only, a new secret key each time it is turned on, and only the song playing now
// can be fetched.
import http from 'http'
import crypto from 'crypto'
import { Readable } from 'stream'
import { lanAddress } from './remote'

export interface Shared { id: string; title: string; artist: string; thumbnail: string; duration: number; position: number; playing: boolean }

const PORT = 39128
let server: http.Server | null = null
let url: string | null = null
const seen = new Map<string, number>()

const sameKey = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** People listening now: pages that asked for the state in the last 6 seconds. */
export function listeners(): number {
  const now = Date.now()
  for (const [c, at] of seen) if (now - at > 6000) seen.delete(c)
  return seen.size
}

export const link = () => url

export function start(state: () => Shared | null, audio: (id: string, range: string | null) => Promise<Response>): Promise<string | null> {
  if (server) return Promise.resolve(url)
  const ip = lanAddress()
  if (!ip) return Promise.resolve(null)
  const key = crypto.randomBytes(16).toString('hex')
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' }
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://zsound')
    if (!sameKey(u.searchParams.get('k') ?? '', key)) {
      res.writeHead(403, headers).end()
      return
    }
    if (req.method === 'GET' && u.pathname === '/') {
      res.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; img-src https:; media-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'" })
      res.end(PAGE)
    } else if (req.method === 'GET' && u.pathname === '/state') {
      const c = u.searchParams.get('c') ?? ''
      if (/^[a-z0-9]{6,16}$/.test(c)) seen.set(c, Date.now())
      const s = state()
      // Local covers (zsa://) only exist inside the app: the page shows its own placeholder.
      res.writeHead(200, { ...headers, 'Content-Type': 'application/json' })
      res.end(JSON.stringify(s && { ...s, thumbnail: s.thumbnail.startsWith('https:') ? s.thumbnail : '' }))
    } else if (req.method === 'GET' && u.pathname.startsWith('/audio/')) {
      const id = u.pathname.slice(7)
      if (id !== state()?.id) {
        res.writeHead(404, headers).end()
        return
      }
      audio(id, req.headers.range ?? null)
        .then((r) => {
          const out: Record<string, string> = { ...headers }
          for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
            const v = r.headers.get(k)
            if (v) out[k] = v
          }
          res.writeHead(r.status, out)
          if (!r.body) return res.end()
          const body = Readable.fromWeb(r.body as import('stream/web').ReadableStream)
          body.on('error', () => res.destroy())
          res.on('close', () => body.destroy())
          body.pipe(res)
        })
        .catch(() => { if (!res.headersSent) res.writeHead(502, headers); res.end() })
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
  server?.closeAllConnections()
  server = null
  url = null
  seen.clear()
}

// The listening page: cover, title, a big "Listen" button (browsers need a tap before sound), volume. Follows the
// host every second: same song, play/pause, and a seek when it drifts more than 0.8 s.
const PAGE = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="referrer" content="no-referrer"><meta name="theme-color" content="#05070d"><title>Zsound · Écoute à plusieurs</title>
<style>
*{box-sizing:border-box;margin:0;-webkit-tap-highlight-color:transparent}
body{min-height:100vh;font-family:-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif;color:#e3e9f6;background:#05070d;display:flex;align-items:center;justify-content:center;overflow:hidden}
#bg{position:fixed;inset:-20%;background-size:cover;background-position:center;filter:blur(60px) saturate(1.4);opacity:.5}
.card{position:relative;width:min(92vw,420px);padding:26px;border-radius:32px;background:linear-gradient(180deg,rgba(255,255,255,.12),rgba(255,255,255,.04) 60%,rgba(42,91,240,.08)),rgba(10,14,28,.45);backdrop-filter:blur(26px) saturate(1.8);-webkit-backdrop-filter:blur(26px) saturate(1.8);box-shadow:inset 0 1px 0 rgba(255,255,255,.2),inset 0 0 0 1px rgba(255,255,255,.07),0 30px 80px rgba(0,0,0,.55)}
.mark{font-weight:800;letter-spacing:-.04em;font-size:18px;background:linear-gradient(135deg,#c3d3ff,#2f5cf0);-webkit-background-clip:text;color:transparent}
.sub{font-size:13px;color:#8b95ab;margin-top:2px}
img,.ph{display:block;width:100%;aspect-ratio:1;object-fit:cover;border-radius:22px;margin:16px 0 18px;background:linear-gradient(135deg,rgba(42,91,240,.35),#0b1020)}
h1{font-size:22px;letter-spacing:-.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
p{color:#8b95ab;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bar{height:4px;border-radius:4px;background:rgba(255,255,255,.12);margin:18px 0 16px;overflow:hidden}.bar i{display:block;height:100%;background:#8fb0ff;width:0}
#go{width:100%;height:56px;border:0;border-radius:28px;color:#fff;font-weight:600;font-size:17px;font-family:inherit;background:radial-gradient(120% 90% at 50% 0%,rgba(255,255,255,.35),transparent 55%),linear-gradient(180deg,#4675ff,#2147d6);box-shadow:inset 0 1px 0 rgba(255,255,255,.4),0 10px 30px rgba(42,91,240,.45)}
#go:active{transform:scale(.97)}
.vol{display:none;align-items:center;gap:12px;color:#8b95ab;font-size:13px}
input[type=range]{flex:1;accent-color:#8fb0ff}
</style></head><body><div id="bg"></div><div class="card">
<div class="mark">Zsound</div><div class="sub">Écoute à plusieurs</div><img id="cover" alt="" hidden><div class="ph" id="ph"></div>
<h1 id="t">…</h1><p id="a"></p><div class="bar"><i id="p"></i></div>
<button id="go">Écouter</button><div class="vol" id="vol">Volume <input id="v" type="range" min="0" max="1" step="0.01" value="1"></div></div>
<script>
const k=new URLSearchParams(location.search).get('k');const c=Math.random().toString(36).slice(2,12);const $=(i)=>document.getElementById(i)
const a=new Audio();a.preload='auto';let cur='',on=false,cover=null
$('go').onclick=()=>{on=true;$('go').style.display='none';$('vol').style.display='flex';a.play().catch(()=>{});tick()}
$('v').oninput=()=>{a.volume=+$('v').value}
async function tick(){try{const t0=performance.now();const s=await (await fetch('/state?k='+k+'&c='+c)).json();const half=(performance.now()-t0)/2000
if(!s){$('t').textContent='Rien en lecture';$('a').textContent='';if(on)a.pause();return}
$('t').textContent=s.title;$('a').textContent=s.artist
const big=(s.thumbnail||'').replace(/=w\\d+-h\\d+/,'=w800-h800');if(big!==cover){cover=big;$('cover').hidden=!big;$('ph').hidden=!!big;if(big){$('cover').src=big;$('bg').style.backgroundImage='url("'+big+'")'}else $('bg').style.backgroundImage=''}
$('p').style.width=(s.duration?Math.min(100,s.position/s.duration*100):0)+'%'
if(!on)return
const at=s.position+(s.playing?half:0)
if(s.id!==cur){cur=s.id;a.src='/audio/'+s.id+'?k='+k;a.addEventListener('loadedmetadata',()=>{a.currentTime=at+(s.playing?0.3:0)},{once:true})}
else if(a.readyState>0&&Math.abs(a.currentTime-at)>0.8)a.currentTime=at
if(s.playing&&a.paused)a.play().catch(()=>{});if(!s.playing&&!a.paused)a.pause()}catch{}}
tick();setInterval(tick,1000)
</script></body></html>`
