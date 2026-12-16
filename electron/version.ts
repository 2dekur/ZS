/** Zsound numbers: 0.1.7, 0.1.71 (a small update of 0.1.7), 0.1.8, 0.1.9, 0.2.0. The last part reads like decimals, so
 *  0.1.8 is newer than 0.1.71 (the updater's own order says the opposite). */
export function isNewer(next: string, current: string): boolean {
  const a = next.split('.')
  const b = current.split('.')
  for (const i of [0, 1]) if (Number(a[i]) !== Number(b[i])) return Number(a[i]) > Number(b[i])
  return Number(`0.${a[2]}`) > Number(`0.${b[2]}`)
}
