// Keyboard shortcuts: defaults, the user's own keys (Settings), and turning a key press into an action. Pure.

export type Action = 'play' | 'next' | 'previous' | 'forward' | 'back' | 'volUp' | 'volDown' | 'mute' | 'search' | 'full'

export const DEFAULT_KEYS: Record<Action, string> = {
  play: 'Space', next: 'Ctrl+ArrowRight', previous: 'Ctrl+ArrowLeft', forward: 'ArrowRight', back: 'ArrowLeft',
  volUp: 'Ctrl+ArrowUp', volDown: 'Ctrl+ArrowDown', mute: 'M', search: 'Ctrl+K', full: 'F',
}
export const ACTIONS = Object.keys(DEFAULT_KEYS) as Action[]

/** "Ctrl+Shift+K" for a key press; null for a modifier alone. */
export function comboOf(e: { key: string; code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): string | null {
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return null
  const key = e.code === 'Space' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key
  return [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+')
}

export const keysOf = (custom?: Partial<Record<Action, string>>): Record<Action, string> => ({ ...DEFAULT_KEYS, ...custom })

export function actionFor(combo: string | null, custom?: Partial<Record<Action, string>>): Action | null {
  if (!combo) return null
  const keys = keysOf(custom)
  return ACTIONS.find((a) => keys[a] === combo) ?? null
}

/** New key for an action. Another action already on that key loses it ('' = no shortcut). */
export function assign(custom: Partial<Record<Action, string>> | undefined, action: Action, combo: string): Partial<Record<Action, string>> {
  const keys = keysOf(custom)
  const next: Partial<Record<Action, string>> = { ...custom, [action]: combo }
  for (const a of ACTIONS) if (a !== action && keys[a] === combo) next[a] = ''
  return next
}

/** "Ctrl + →" for display. */
export const pretty = (combo: string) => combo
  ? combo.replace('ArrowRight', '→').replace('ArrowLeft', '←').replace('ArrowUp', '↑').replace('ArrowDown', '↓').split('+').join(' + ')
  : '—'
