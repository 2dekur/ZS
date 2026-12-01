// ZS AI: Whisper running locally (WebGPU when available, WASM otherwise). Writes lyrics for songs that have none.
// The model downloads once (cached by the browser cache); the runtime ships with the app.
import { pipeline, env, Tensor } from '@huggingface/transformers'

env.allowLocalModels = false
// Dev server (http) serves public/ at the root; the packaged app loads the worker from dist/assets.
const ortBase = new URL(self.location.protocol.startsWith('http') ? '/ort/' : '../ort/', self.location.href).href
;(env.backends.onnx as any).wasm.wasmPaths = {
  mjs: `${ortBase}ort-wasm-simd-threaded.asyncify.mjs`,
  wasm: `${ortBase}ort-wasm-simd-threaded.asyncify.wasm`,
}

// 'base' for writing and syncing alike. Measured against LRCLIB timings on 3 rap tracks: 'tiny' was only 17% faster and
// up to 1 s less accurate. (The _timestamped export can time every word, but measured ~5x slower: not worth it.)
const MODEL = 'onnx-community/whisper-base'
// Four 30 s windows per GPU pass instead of one at a time: measured 1.6x faster, same lines, same memory.
const BATCH = 4

// Languages rap and pop are mostly sung in. Whisper base often mistakes a Dutch or German track over a beat for
// Romanian or Welsh: rarer languages must win clearly to be picked (the user can still force one).
const COMMON = new Set(['fr', 'en', 'de', 'nl', 'es', 'it', 'pt', 'ar', 'tr', 'pl', 'ru', 'uk', 'ja', 'ko', 'zh', 'hi', 'sv', 'da', 'no', 'el', 'he', 'sw', 'ln', 'yo', 'id'])
type Pipe = any
let pipe: Promise<Pipe> | null = null

async function load(onProgress: (pct: number) => void): Promise<Pipe> {
  const gpu = (navigator as any).gpu ? await (navigator as any).gpu.requestAdapter().catch(() => null) : null
  const files = new Map<string, { loaded: number; total: number }>()
  return pipeline('automatic-speech-recognition', MODEL, {
    device: gpu ? 'webgpu' : 'wasm',
    // Measured on a 2:16 rap track: a full-precision decoder is both faster on the GPU and more accurate than q4.
    dtype: gpu ? (gpu.features.has('shader-f16') ? 'fp16' : 'fp32') : 'q8',
    progress_callback: (p: any) => {
      if (p.status !== 'progress' || !p.total) return
      files.set(p.file, { loaded: p.loaded, total: p.total })
      let loaded = 0
      let total = 0
      for (const f of files.values()) { loaded += f.loaded; total += f.total }
      onProgress(Math.round((loaded / total) * 100))
    },
  } as any)
}

/** Whisper's language guess, averaged over 3 windows (30/50/70 % of the song): one window alone is easily fooled
 *  by a beat or a featured artist. */
async function detectLanguage(p: Pipe, pcm: Float32Array): Promise<string | null> {
  const rate = 16000
  const langToId: Record<string, number> = p.model.generation_config?.lang_to_id ?? {}
  const langs = Object.entries(langToId)
  const sot = p.model.generation_config?.decoder_start_token_id ?? 50258
  const starts = pcm.length > 90 * rate ? [0.3, 0.5, 0.7].map((f) => Math.floor(pcm.length * f - 15 * rate)) : [0]
  const total = new Float64Array(langs.length)
  for (const start of starts) {
    const { input_features } = await p.processor(pcm.subarray(Math.max(0, start), Math.max(0, start) + 30 * rate))
    const out = await p.model({ input_features, decoder_input_ids: new Tensor('int64', BigInt64Array.from([BigInt(sot)]), [1, 1]) })
    const logits = out.logits.data as Float32Array
    const row = logits.subarray(logits.length - out.logits.dims.at(-1))
    // Softmax over the language tokens only, so each window counts the same.
    const max = Math.max(...langs.map(([, id]) => row[id]))
    const exp = langs.map(([, id]) => Math.exp(row[id] - max))
    const sum = exp.reduce((a, b) => a + b, 0)
    exp.forEach((v, k) => { total[k] += (v / sum) * (COMMON.has(langs[k][0].replace(/[<|>]/g, '')) ? 1 : 0.15) })
  }
  let best = -1
  total.forEach((v, k) => { if (best < 0 || v > total[best]) best = k })
  return best < 0 ? null : langs[best][0].replace(/[<|>]/g, '')
}

// One transcription at a time (the PC stays usable), and only the latest song: skipped ones are dropped.
let queue: Promise<void> = Promise.resolve()
let latest = 0
self.onmessage = (e: MessageEvent<{ job: number; pcm: Float32Array; language?: string }>) => {
  latest = e.data.job
  queue = queue.then(() => run(e.data.job, e.data.pcm, e.data.language))
}

async function run(job: number, pcm: Float32Array, forced?: string) {
  const post = (m: object) => self.postMessage({ job, ...m })
  if (job !== latest) return post({ type: 'error', message: 'skipped' })
  try {
    pipe ??= load((pct) => post({ type: 'progress', stage: 'model', pct }))
    const p = await pipe
    post({ type: 'progress', stage: 'listen' })
    const language = forced || (await detectLanguage(p, pcm).catch(() => null))
    post({ type: 'progress', stage: 'write', language })
    // Segment timestamps (fast); zsai.ts spreads each segment's words over its time span.
    // 3 s overlap between 30 s windows (measured: Whisper 40% faster than 5 s, same lines).
    const out = await p(pcm, { return_timestamps: true, chunk_length_s: 30, stride_length_s: 3, batch_size: BATCH, task: 'transcribe', ...(language ? { language } : {}) })
    post({ type: 'done', chunks: out.chunks ?? [], language })
  } catch (err) {
    pipe = null
    post({ type: 'error', message: String((err as Error)?.message ?? err) })
  }
}
