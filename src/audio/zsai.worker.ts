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

// 'base': lyrics ready in about the time the song plays. 'small' is more accurate but slower than the song on most GPUs.
const MODEL = 'onnx-community/whisper-base'
type Pipe = any
let pipe: Promise<Pipe> | null = null

async function load(onProgress: (pct: number) => void): Promise<Pipe> {
  const gpu = (navigator as any).gpu ? await (navigator as any).gpu.requestAdapter().catch(() => null) : null
  const files = new Map<string, { loaded: number; total: number }>()
  return pipeline('automatic-speech-recognition', MODEL, {
    device: gpu ? 'webgpu' : 'wasm',
    dtype: gpu ? { encoder_model: gpu.features.has('shader-f16') ? 'fp16' : 'fp32', decoder_model_merged: 'q4' } : 'q8',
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

/** Whisper's own language guess on 30 s from the middle of the song (the intro is often just the beat). */
async function detectLanguage(p: Pipe, pcm: Float32Array): Promise<string | null> {
  const rate = 16000
  const start = pcm.length > 75 * rate ? Math.floor(pcm.length / 2 - 15 * rate) : 0
  const { input_features } = await p.processor(pcm.subarray(start, start + 30 * rate))
  const langToId: Record<string, number> = p.model.generation_config?.lang_to_id ?? {}
  const sot = p.model.generation_config?.decoder_start_token_id ?? 50258
  const out = await p.model({ input_features, decoder_input_ids: new Tensor('int64', BigInt64Array.from([BigInt(sot)]), [1, 1]) })
  const logits = out.logits.data as Float32Array
  const vocab = out.logits.dims.at(-1)
  const row = logits.subarray(logits.length - vocab)
  let best: string | null = null
  let score = -Infinity
  for (const [token, id] of Object.entries(langToId)) {
    if (row[id] > score) { score = row[id]; best = token.replace(/[<|>]/g, '') }
  }
  return best
}

self.onmessage = async (e: MessageEvent<{ job: number; pcm: Float32Array }>) => {
  const { job, pcm } = e.data
  const post = (m: object) => self.postMessage({ job, ...m })
  try {
    pipe ??= load((pct) => post({ type: 'progress', stage: 'model', pct }))
    const p = await pipe
    post({ type: 'progress', stage: 'listen' })
    const language = await detectLanguage(p, pcm).catch(() => null)
    post({ type: 'progress', stage: 'write', language })
    const out = await p(pcm, { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5, task: 'transcribe', ...(language ? { language } : {}) })
    post({ type: 'done', chunks: out.chunks ?? [], language })
  } catch (err) {
    pipe = null
    post({ type: 'error', message: String((err as Error)?.message ?? err) })
  }
}
