import { useEffect, useState } from 'react'
import { useXmas } from '../theme'

const FLAKES = Array.from({ length: 36 }, () => {
  const size = 2 + Math.random() * 4
  return {
    left: `${Math.random() * 100}%`, width: size, height: size, opacity: 0.25 + size / 12,
    animationDuration: `${9 - size + Math.random() * 3}s`, animationDelay: `${Math.random() * 6}s`,
    ['--drift' as string]: `${Math.round(Math.random() * 120 - 60)}px`,
  }
})

/** One short snowfall when the Christmas theme comes on, then nothing is left running. */
export default function Snow() {
  const xmas = useXmas()
  const [falling, setFalling] = useState(false)
  useEffect(() => {
    setFalling(xmas)
    const end = setTimeout(() => setFalling(false), 17_000)
    return () => clearTimeout(end)
  }, [xmas])
  if (!falling || document.documentElement.dataset.anim === 'lite') return null
  return <div className="snow" aria-hidden>{FLAKES.map((style, i) => <i key={i} style={style} />)}</div>
}
