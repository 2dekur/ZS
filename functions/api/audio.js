import { resolveStream, isGoogleVideo, VIDEO_ID, lastResolveError } from '../_lib/yt.js'

const UA = {
  IOS_PRODUCER: 'com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
  VISIONOS: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  ANDROID_VR: 'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
}
const PASS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']

function upstream(url, range) {
  const headers = { 'User-Agent': UA[new URL(url).searchParams.get('c')] ?? UA.IOS_PRODUCER }
  if (range) headers.Range = range // only the Range of the phone goes on, never its IP, cookies or UA
  return fetch(url, { headers })
}

// GET /api/audio?id=…&q=…&u=… : relays the audio bytes with Range support, streamed, nothing buffered.
export async function onRequestGet({ request }) {
  const p = new URL(request.url).searchParams
  const id = p.get('id') ?? ''
  const range = request.headers.get('Range')
  let url = p.get('u') ?? ''
  if (!VIDEO_ID.test(id)) return new Response('bad id', { status: 400 })
  if (url && !isGoogleVideo(url)) return new Response('bad url', { status: 400 })

  let res = url ? await upstream(url, range) : null
  // Link missing, expired (~6 h) or bound to another Cloudflare exit IP: resolve again from the id, on this exit.
  // If YouTube refuses this exit (no formats), stop at once: the phone retries, and its next request leaves elsewhere.
  for (let tries = 0; (!res || res.status === 403 || res.status === 410) && tries < 2; tries++) {
    const f = await resolveStream(id, p.get('q') === 'low' ? 'low' : 'high').catch(() => null)
    if (!f) break
    res = await upstream(f.url, range)
  }
  if (!res) return new Response(`unplayable: ${lastResolveError}`, { status: 404 })
  if (!res.ok) return new Response(`upstream ${res.status}`, { status: 502 })

  const headers = new Headers({ 'Cache-Control': 'private, max-age=3600' })
  for (const h of PASS) {
    const v = res.headers.get(h)
    if (v) headers.set(h, v)
  }
  if (!headers.has('accept-ranges')) headers.set('Accept-Ranges', 'bytes')
  return new Response(res.body, { status: res.status, headers })
}
