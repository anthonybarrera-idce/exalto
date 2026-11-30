import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Lang } from './i18n.ts'

/* ---------- Hero screen stack ----------
 * The home hero's pile of app screens (styles under "Hero screen stack" in index.css). Closed, it
 * is a tilted pile standing in the wordmark. On hover or tap it stands up and the screens line up
 * in one row. The wordmark's letters cross every screen in a pale tint: a flat pale copy of the
 * word lies over the stage and this component cuts it to the screens' outlines, frame by frame
 * while they move.
 */

// The screens, from the top of the pile down. `seat` is a screen's place in the open row: 0 in
// the middle, negative to the left.
const SCREENS = [
  { shot: 'practice', seat: 0 },
  { shot: 'lyrics', seat: -1 },
  { shot: 'hymns', seat: 1 },
  { shot: 'explore', seat: -2 },
  { shot: 'playlists', seat: 2 },
]

// Twelve points on a screen's outline, in % of its box: three on each rounded corner (the
// corner radius is 10.3% of the width by 4.76% of the height, as in index.css).
const RX = 10.3
const RY = 4.76
const MID = 0.293 // how far along a corner's curve its middle point sits
const OUTLINE: [number, number][] = [
  [0, RY], [RX * MID, RY * MID], [RX, 0],
  [100 - RX, 0], [100 - RX * MID, RY * MID], [100, RY],
  [100, 100 - RY], [100 - RX * MID, 100 - RY * MID], [100 - RX, 100],
  [RX, 100], [RX * MID, 100 - RY * MID], [0, 100 - RY],
]

/** `word` is the wordmark's markup, drawn again here as the pale copy that crosses the screens. */
export function HeroStack({ lang, word }: { lang: Lang; word: ReactNode }) {
  const scene = useRef<HTMLDivElement>(null)
  const stack = useRef<HTMLDivElement>(null)
  const over = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  // Asks the cut to keep following the screens for a while; set by the effect below.
  const follow = useRef<(ms?: number) => void>(() => {})

  useEffect(() => {
    const box = scene.current
    const pale = over.current
    const pile = stack.current
    if (!box || !pale || !pile) return
    const cards = [...pile.querySelectorAll<HTMLElement>('.stack-card')].map((card) => ({
      card,
      dots: [...card.querySelectorAll<HTMLElement>('.stack-dot')],
    }))
    // Where each screen's outline lands on the page, tilt and all, is the shape to cut.
    const cut = () => {
      const origin = box.getBoundingClientRect()
      const shape = cards
        // A screen that has not faded in yet takes no letters.
        .filter(({ card }) => Number(getComputedStyle(card).opacity) > 0.5)
        .map(
          ({ dots }) =>
            dots
              .map((d, n) => {
                const r = d.getBoundingClientRect()
                return `${n ? 'L' : 'M'}${(r.left - origin.left).toFixed(1)} ${(r.top - origin.top).toFixed(1)}`
              })
              .join(' ') + ' Z',
        )
        .join(' ')
      // With no screen in yet there is nothing to show: an empty shape hides the letters.
      pale.style.clipPath = `path('${shape || 'M0 0'}')`
      pale.dataset.on = 'true'
    }
    let until = 0
    let frame = 0
    const tick = () => {
      cut()
      frame = performance.now() < until ? requestAnimationFrame(tick) : 0
    }
    follow.current = (ms = 1600) => {
      until = Math.max(until, performance.now() + ms)
      if (!frame) frame = requestAnimationFrame(tick)
    }
    // The entrance moves the screens for about three seconds after the page opens.
    follow.current(3400)
    const moved = () => follow.current()
    const events = ['pointerenter', 'pointerleave', 'pointermove', 'click'] as const
    events.forEach((e) => pile.addEventListener(e, moved))
    const resized = () => follow.current(300)
    window.addEventListener('resize', resized)
    window.addEventListener('load', resized)
    return () => {
      cancelAnimationFrame(frame)
      events.forEach((e) => pile.removeEventListener(e, moved))
      window.removeEventListener('resize', resized)
      window.removeEventListener('load', resized)
    }
  }, [])

  return (
    <div ref={scene} className="stack-scene">
      {/* A tap keeps the stack open; another closes it. (The stage is decoration: no focus stop.) */}
      <div ref={stack} className="stack" data-open={open} onClick={() => setOpen((o) => !o)}>
        {SCREENS.map((s, n) => (
          <div key={s.shot} className="stack-card" style={{ '--i': n, '--c': s.seat } as CSSProperties}>
            <img
              src={`/img/phone-${s.shot}-${lang}.webp`}
              alt=""
              width={537}
              height={1166}
              decoding="async"
              fetchPriority={n === 0 ? 'high' : 'auto'}
            />
            {OUTLINE.map(([x, y], d) => (
              <i key={d} className="stack-dot" style={{ left: `${x}%`, top: `${y}%` }} />
            ))}
          </div>
        ))}
      </div>
      <div ref={over} className="stack-over">
        {word}
      </div>
    </div>
  )
}
