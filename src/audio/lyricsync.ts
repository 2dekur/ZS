// Synced lyrics timing: which line and which words are being sung at a given heard time. Pure, tested in
// scripts/check-algo.ts; Lyrics.tsx calls it every frame with engine.heardTime().

/** A line appears a hair before it is sung (the eye reads just ahead); a word lights as it is sung. */
export const LINE_LEAD = 0.1
export const WORD_LEAD = 0.05

/** Index of the line at time t (-1 before the first line). Lines are sorted by time: binary search. */
export function lineAt(lines: { time: number }[], t: number): number {
  let lo = 0
  let hi = lines.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].time <= t) { found = mid; lo = mid + 1 } else hi = mid - 1
  }
  return found
}

/** How many parts of the sung line are lit at time t. With word timings: the words already started. Without: the
 *  line is spread over its length (~75 ms a character, at least 1.2 s, never past the next line). `parts` alternate
 *  words and spaces, as from text.split(/(\s+)/). */
export function litCount(parts: string[], t: number, start: number, next?: number, words?: { t: number }[]): number {
  if (words?.length) {
    let n = 0
    while (n < words.length && words[n].t <= t + WORD_LEAD) n++
    return n
  }
  const len = parts.reduce((a, p) => a + p.length, 0) || 1
  const end = Math.min(next ?? Infinity, start + Math.max(1.2, len * 0.075))
  const p = Math.min(1, Math.max(0, (t + WORD_LEAD - start) / Math.max(0.5, end - start)))
  let at = 0
  let n = 0
  for (const part of parts) {
    if (at / len >= p) break
    at += part.length
    n++
  }
  return n
}
