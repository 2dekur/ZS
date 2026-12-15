// Christmas theme: colours in global.css ([data-theme='noel']), the snowy logo, window and tray icon.
import { getDefaultStore, useAtomValue } from 'jotai'
import { settingsAtom } from './store/player'
import { inSeason } from './audio/algo'
import type { Settings } from './types'

/** Your choice in Settings, else on by itself in season. */
export const xmasOn = (s: Settings) => s.xmas ?? inSeason(new Date())
export const useXmas = () => xmasOn(useAtomValue(settingsAtom))

export function startTheme() {
  const store = getDefaultStore()
  let on: boolean | null = null
  const apply = () => {
    const now = xmasOn(store.get(settingsAtom))
    if (now === on) return
    on = now
    document.documentElement.dataset.theme = on ? 'noel' : 'zs'
    window.zsound.setXmas(on)
  }
  apply()
  store.sub(settingsAtom, apply)
}
