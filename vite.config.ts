import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import electron from 'vite-plugin-electron'
import renderer from 'vite-plugin-electron-renderer'
import path from 'path'
import fs from 'fs'

// ZS AI runs Whisper on onnxruntime-web: its WASM runtime ships inside the app (public/ort), never fetched from a CDN.
function ortRuntime() {
  return {
    name: 'zs-ort-runtime',
    buildStart() {
      const tf = require.resolve('@huggingface/transformers')
      let dir = path.dirname(require.resolve('onnxruntime-web', { paths: [tf] }))
      while (path.basename(dir) !== 'onnxruntime-web') dir = path.dirname(dir)
      const out = path.resolve(__dirname, 'public/ort')
      fs.mkdirSync(out, { recursive: true })
      for (const f of ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']) {
        const from = path.join(dir, 'dist', f)
        const to = path.join(out, f)
        if (!fs.existsSync(to) || fs.statSync(to).size !== fs.statSync(from).size) fs.copyFileSync(from, to)
      }
    },
  }
}

export default defineConfig({
  worker: { format: 'es' },
  plugins: [
    ortRuntime(),
    react(),
    electron([
      {
        entry: 'electron/main.ts',
        onstart(options) {
          options.startup()
        },
        vite: {
          build: {
            outDir: 'dist-electron',
            sourcemap: false,
          },
        },
      },
      {
        entry: 'electron/preload.ts',
        onstart(options) {
          options.reload()
        },
        vite: {
          build: {
            outDir: 'dist-electron',
            sourcemap: false,
          },
        },
      },
    ]),
    renderer(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
})

