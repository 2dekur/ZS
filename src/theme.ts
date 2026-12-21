// The look: the chosen theme (colours in global.css, [data-theme]), and Christmas on top of it in season (the snowy
// logo, window and tray icon; its night-blue colours go with Liquid Glass only).
import { getDefaultStore, useAtomValue } from 'jotai'
import { settingsAtom, appInfoAtom } from './store/player'
import { inSeason } from './audio/algo'
import type { Settings, Theme } from './types'

export const themeOf = (s: Settings): Theme => s.theme ?? 'glass'
/** Your choice in Settings, else on by itself in season. */
export const xmasOn = (s: Settings) => s.xmas ?? inSeason(new Date())
export const useXmas = () => xmasOn(useAtomValue(settingsAtom))

export function startTheme() {
  const store = getDefaultStore()
  let on: boolean | null = null
  const apply = () => {
    const s = store.get(settingsAtom)
    const root = document.documentElement.dataset
    root.theme = xmasOn(s) && themeOf(s) === 'glass' ? 'noel' : themeOf(s)
    // Blur and movement only when the GPU draws the window, and never in the Basic theme.
    root.anim = themeOf(s) === 'basic' || store.get(appInfoAtom)?.hardwareAcceleration === false ? 'lite' : 'full'
    if (xmasOn(s) !== on) window.zsound.setXmas(on = xmasOn(s))
  }
  apply()
  store.sub(settingsAtom, apply)
  store.sub(appInfoAtom, apply)
}
