import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'

/** Sets the stagger step (`--i`) an entrance uses for its delay. */
export const i = (n: number) => ({ '--i': n }) as CSSProperties

/** An underlined link with an arrow. `down` points the arrow down-right. */
export function ULink({ href, children, down }: { href: string; children: ReactNode; down?: boolean }) {
  return (
    <a href={href} className="ulink text-text">
      {children}
      <span aria-hidden="true" className={`arrow ${down ? 'arrow-down' : ''}`}>
        {down ? '↘' : '↗'}
      </span>
    </a>
  )
}

export type Head = 'oval' | 'triangle' | 'diamond' | 'square'

/** A shape note: its head and a stem that starts on the head. Drawn in a 100 × 215 box. */
export function ShapeNote({ head }: { head: Head }) {
  return (
    <svg viewBox="0 0 100 215" fill="currentColor" aria-hidden="true">
      <rect x="96" y="0" width="4" height={head === 'triangle' ? 195 : 155} />
      {head === 'oval' && <ellipse cx="50" cy="157" rx="50" ry="36" />}
      {head === 'triangle' && <path d="M0,195 L50,115 L100,195 Z" />}
      {head === 'diamond' && <path d="M50,110 L100,155 L50,200 L0,155 Z" />}
      {head === 'square' && <path d="M0,117 H100 V193 H0 Z" />}
    </svg>
  )
}

/* ---------- Scroll parallax ----------
 * One scroll listener for the whole site moves every decorative note (see "Scroll parallax" in
 * index.css). Each note gets `--sy`, a distance in px, and multiplies it by its own speed `--k`:
 *  - a `Deco` note: how far the middle of its anchor (its parent, or the nearest
 *    `[data-parallax-anchor]`) has passed the middle of the window; zero when centred.
 *  - a hero stage: how far the page has scrolled, shared by all the notes on the stage.
 * Nothing runs when motion is reduced.
 */
const drifting = new Set<HTMLElement>()
const stages = new Set<HTMLElement>()
let frame = 0
let queued = false
let watcher: ResizeObserver | null = null

function measure() {
  frame = 0
  queued = false
  const vh = window.innerHeight
  // Read every position first, then write, so the browser lays the page out once.
  const next: [HTMLElement, string][] = []
  for (const el of drifting) {
    const anchor = el.closest<HTMLElement>('[data-parallax-anchor]') ?? el.parentElement
    if (!anchor) continue
    const r = anchor.getBoundingClientRect()
    if (!r.width && !r.height) continue
    // Past the window's edge the note can't be seen: hold it at the edge value.
    const reach = (vh + r.height) / 2
    const d = Math.max(-reach, Math.min(reach, vh / 2 - (r.top + r.height / 2)))
    next.push([el, d.toFixed(1)])
  }
  const sy = String(Math.min(window.scrollY, 1400))
  for (const el of stages) next.push([el, sy])
  for (const [el, v] of next) if (el.style.getPropertyValue('--sy') !== v) el.style.setProperty('--sy', v)
}
const onScroll = () => {
  if (!frame) frame = requestAnimationFrame(measure)
}

/** Moves the element with the page: `stage` shares the scroll distance, `drift` measures its own. */
function useParallax(kind: 'drift' | 'stage') {
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const set = kind === 'stage' ? stages : drifting
    if (!drifting.size && !stages.size) {
      window.addEventListener('scroll', onScroll, { passive: true })
      window.addEventListener('resize', onScroll, { passive: true })
      // The page can grow or shrink without scrolling (images, opened answers).
      watcher = new ResizeObserver(onScroll)
      watcher.observe(document.body)
    }
    set.add(el)
    // Place it before the first paint, once for all the notes mounted together.
    if (!queued) {
      queued = true
      queueMicrotask(measure)
    }
    return () => {
      set.delete(el)
      if (drifting.size || stages.size) return
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      watcher?.disconnect()
      watcher = null
      cancelAnimationFrame(frame)
      frame = 0
    }
  }, [kind])
  return ref
}

// Speeds for notes that don't name one: px moved per px scrolled. Most rise a little faster than
// the page, some lag behind it, so neighbours seem to sit at different depths.
const SPEEDS = [-0.09, 0.06, -0.05, -0.12, 0.04, -0.07, 0.08, -0.1]
function speedFor(key: string) {
  let h = 0
  for (let n = 0; n < key.length; n++) h = (h * 31 + key.charCodeAt(n)) >>> 0
  return SPEEDS[h % SPEEDS.length]
}

/**
 * A pale shape note placed behind the content. `className` gives its place, width and tint.
 * It drifts as its section scrolls by: `speed` is px moved per px scrolled (negative rises faster
 * than the page, positive lags behind it, 0 stays put). Left out, the note gets one of a few
 * speeds picked from its place and shape, so it is the same on every visit.
 */
export function Deco({ head, className, speed, turn }: { head: Head; className: string; speed?: number; turn?: number }) {
  const ref = useParallax('drift')
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={`deco pointer-events-none absolute ${className}`}
      style={{ '--k': speed ?? speedFor(head + className), rotate: turn ? `${turn}deg` : undefined } as CSSProperties}
    >
      <ShapeNote head={head} />
    </span>
  )
}

/* ---------- Staff waves ----------
 * The five lines of a music staff, drawn as one slow wave across the page behind the notes (see
 * "Staff waves" in index.css). Like the notes they sit at three depths: a far staff is fine, soft
 * and pale and lags behind the page; a near one is bolder and rises faster than it.
 */
const STAVES = {
  far: { gap: 9, amp: 16, waves: 3, stroke: 1, k: 0.2, flow: 150 },
  mid: { gap: 15, amp: 26, waves: 2, stroke: 1.25, k: 0.07, flow: 110 },
  near: { gap: 24, amp: 38, waves: 2, stroke: 1.6, k: -0.14, flow: 80 },
}
export type Depth = keyof typeof STAVES

// The wave is drawn twice side by side, so sliding it left by half its width loops without a seam.
const STAFF_W = 2880
function wave(y: number, amp: number, waves: number) {
  let d = ''
  for (let x = 0; x <= STAFF_W; x += 24) {
    d += `${x ? 'L' : 'M'}${x},${(y + amp * Math.sin((x / STAFF_W) * waves * 4 * Math.PI)).toFixed(1)}`
  }
  return d
}

/**
 * One wavy staff, filling its parent's width. `className` gives its place and colour, `turn` tilts
 * it (deg), and `shift` starts the wave part-way along (0 to 1) so two staves don't rise together.
 */
export function Staff({ depth, className = '', turn = 0, shift = 0 }: { depth: Depth; className?: string; turn?: number; shift?: number }) {
  const ref = useParallax('drift')
  const s = STAVES[depth]
  const h = s.gap * 4 + s.amp * 2 + 4
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={`staff ${depth} ${className}`}
      style={{ height: h, '--k': s.k, '--flow': `${s.flow}s`, '--shift': `${(-shift * s.flow).toFixed(0)}s`, rotate: turn ? `${turn}deg` : undefined } as CSSProperties}
    >
      <svg viewBox={`0 0 ${STAFF_W} ${h}`} preserveAspectRatio="none" fill="none" stroke="currentColor" strokeWidth={s.stroke}>
        {[0, 1, 2, 3, 4].map((n) => (
          <path key={n} d={wave(2 + s.amp + n * s.gap, s.amp, s.waves)} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
    </span>
  )
}

/* ---------- Note field ----------
 * Shape notes scattered down the whole page, behind the content, at three depths: far notes are
 * small, soft and pale and lag behind the page; near ones are large and rise faster than it; the
 * middle ones sit in between. Scrolling pulls the layers apart (see "Note field" in index.css).
 */
const DEPTHS = [
  { name: 'far', min: 24, max: 38, k: 0.24 },
  { name: 'mid', min: 46, max: 68, k: 0.08 },
  { name: 'near', min: 92, max: 132, k: -0.22 },
]
const FIELD_ORDER = [0, 1, 0, 2, 0, 1]
const FIELD_STAVES: Depth[] = ['mid', 'far', 'near', 'far']
const FIELD_HEADS: Head[] = ['oval', 'triangle', 'diamond', 'square']
const FIELD_TONES = ['text-tint-peach', 'text-tint-teal', 'text-tint-amber', 'text-tint-sky', 'text-tint-orange', 'text-tint-cyan', 'text-tint-ink']

/**
 * Fills its parent (which must be `relative isolate`) with drifting notes, one about every `gap`
 * px from `from` px down, so a longer page gets more of them. Each note's place, size and depth
 * come from its number in the list, not from chance: the page looks the same on every visit.
 */
export function NoteField({ from = 260, gap = 290 }: { from?: number; gap?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    // Rounded, so the notes aren't laid out again for every small change in the page's height.
    const read = () => setHeight(Math.floor(el.offsetHeight / gap) * gap)
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [gap])
  const count = Math.max(0, Math.floor((height - from - 120) / gap))
  // A staff about every three notes, the far ones most often.
  const staves = Math.max(0, Math.ceil((height - from - 200) / (gap * 3)))
  return (
    <div ref={ref} aria-hidden="true" className="note-field">
      {Array.from({ length: staves }, (_, n) => {
        const depth = FIELD_STAVES[n % FIELD_STAVES.length]
        return (
          <span key={`s${n}`} className="field-staff" style={{ top: from + 60 + n * gap * 3 }}>
            <Staff depth={depth} className={depth === 'near' ? 'text-pill' : 'text-line'} turn={n % 2 ? 3 : -4} shift={(n * 0.37) % 1} />
          </span>
        )
      })}
      {Array.from({ length: count }, (_, n) => {
        const r = (seed: number) => {
          const x = Math.sin((n + 1) * seed) * 10000
          return x - Math.floor(x)
        }
        // Half the notes are far, a third in the middle and the rest near.
        const depth = DEPTHS[FIELD_ORDER[n % FIELD_ORDER.length]]
        const size = depth.min + r(7.1) * (depth.max - depth.min)
        // Notes keep to the page's edges, alternating sides; the small far ones may wander inward.
        const inward = depth.name === 'far' ? r(5.9) * 22 : r(5.9) * 7
        const side = n % 2 ? `${(90 - inward).toFixed(1)}%` : `${(2 + inward).toFixed(1)}%`
        return (
          <span
            key={n}
            className={`field-note ${depth.name}`}
            style={{ top: from + n * gap + (r(11.7) - 0.5) * gap * 0.5, left: side, '--w': size.toFixed(0) } as CSSProperties}
          >
            <Deco
              head={FIELD_HEADS[Math.floor(r(2.9) * FIELD_HEADS.length)]}
              className={`top-0 left-0 w-full ${FIELD_TONES[n % FIELD_TONES.length]}`}
              speed={depth.k * (0.8 + r(8.3) * 0.4)}
              turn={(r(4.7) > 0.72 ? 180 : 0) + Math.round((r(6.1) - 0.5) * 28)}
            />
          </span>
        )
      })}
    </div>
  )
}

/* ---------- Hero stage notes ---------- */

/** A note on a hero stage: place and size in % of the stage, tint and turn (deg). Its size is
 *  also its depth: see `Stage`. */
export type StageNote = { head: Head; left: number; top: number; size: number; tone: string; turn?: number }

// Each note moves on two loops at once: a wide wander and a smaller drift inside it. Each loop
// has its own path, reach, pace, direction and starting point, and the two never share a length,
// so a note's path takes minutes to repeat and no two notes move alike. The numbers come from
// the note's place in the list, not from chance, so the page looks the same on every visit.
const PATHS = ['wander-a', 'wander-b', 'wander-c', 'wander-d']
function wander(n: number) {
  const r = (seed: number) => {
    const x = Math.sin((n + 1) * seed) * 10000
    return x - Math.floor(x)
  }
  const spread = (seed: number, max: number) => (r(seed) * 2 - 1) * max
  // Keep every reach away from zero so no note sits nearly still.
  const reach = (seed: number, min: number, max: number) => (r(seed) > 0.5 ? 1 : -1) * (min + r(seed + 1) * (max - min))
  return {
    outer: {
      '--fx': `${reach(12.9, 1.6, 4.2).toFixed(2)}cqw`,
      '--fy': `${reach(78.2, 1.2, 3.4).toFixed(2)}cqw`,
      '--fr': `${spread(37.7, 16).toFixed(1)}deg`,
      '--fz': (0.9 + r(21.3) * 0.25).toFixed(2),
      animationName: PATHS[Math.floor(r(5.7) * PATHS.length)],
      animationDuration: `${(11 + r(4.1) * 17).toFixed(1)}s`,
      animationDelay: `${(-r(9.3) * 30).toFixed(1)}s`,
      animationDirection: r(2.3) > 0.5 ? 'normal' : 'reverse',
    },
    inner: {
      '--gx': `${reach(55.1, 0.5, 1.8).toFixed(2)}cqw`,
      '--gy': `${reach(91.7, 0.6, 2.2).toFixed(2)}cqw`,
      '--gr': `${spread(63.9, 9).toFixed(1)}deg`,
      animationDuration: `${(5 + r(31.4) * 8).toFixed(1)}s`,
      animationDelay: `${(-r(17.6) * 12).toFixed(1)}s`,
      animationDirection: r(8.8) > 0.5 ? 'alternate' : 'alternate-reverse',
    },
  }
}

/**
 * A hero stage (`.stage`): its notes float on their own and drift as the page scrolls. The
 * wordmark and the phone or window go in as children, over the notes.
 *
 * The notes sit at different depths, told by their size: the smallest are far away, so they are
 * soft and pale and barely move on scroll; the largest are close, sharp and move the most.
 */
export function Stage({ notes, className = '', children }: { notes: StageNote[]; className?: string; children: ReactNode }) {
  const ref = useParallax('stage')
  const sizes = notes.map((n) => n.size)
  const small = Math.min(...sizes)
  const span = Math.max(...sizes) - small || 1
  return (
    <div ref={ref as RefObject<HTMLDivElement | null>} className={`stage ${className}`} aria-hidden="true">
      {/* Two staves wave across the stage, behind the notes. */}
      <Staff depth="far" className="top-[10%] text-pill" turn={-3} />
      <Staff depth="mid" className="top-[52%] text-pill" turn={2} shift={0.4} />
      {notes.map((n, idx) => {
        const w = wander(idx)
        // 0 for the farthest note on the stage, 1 for the nearest. Squared, so most notes sit
        // well back and only the largest come close.
        const near = ((n.size - small) / span) ** 2
        const blur = Math.max(0, 0.4 - near) * 5.5
        return (
          <span
            key={idx}
            className={`stage-note ${n.tone}`}
            style={
              {
                left: `${n.left}%`,
                top: `${n.top}%`,
                // The deeper a note is, the smaller it looks.
                width: `${(n.size * (0.76 + near * 0.24)).toFixed(2)}cqw`,
                rotate: n.turn ? `${n.turn}deg` : undefined,
                // px moved per px scrolled: far notes nearly keep their place, near ones rise fast.
                '--k': (-(0.06 + near * 0.38)).toFixed(3),
                opacity: (0.5 + near * 0.5).toFixed(2),
                filter: blur ? `blur(${blur.toFixed(2)}px)` : undefined,
                ...w.outer,
              } as CSSProperties
            }
          >
            <span className="stage-drift" style={{ ...w.inner, ...i(idx) } as CSSProperties}>
              <ShapeNote head={n.head} />
            </span>
          </span>
        )
      })}
      {children}
    </div>
  )
}

/** The rule and the two small labels that open a numbered section or a page. */
export function SectionHead({ left, right }: { left: string; right: string }) {
  return (
    <div>
      <div className="rule h-px bg-line" />
      <div className="flex justify-between gap-6 pt-5">
        <p className="label fade text-text">{left}</p>
        <p className="label fade text-right text-text" style={i(1)}>
          {right}
        </p>
      </div>
    </div>
  )
}

/** A two-line heading: the first line in the sans, the second in italic serif. Each rises from a mask. */
export function TwoLines({ lines }: { lines: [string, string] }) {
  return (
    <>
      <span className="line">
        <span>{lines[0]}</span>
      </span>
      <span className="line">
        <span className="serif-line" style={i(1)}>
          {lines[1]}
        </span>
      </span>
    </>
  )
}

/**
 * Plays each `[data-reveal]` part inside the returned element once, when it scrolls into view
 * (see the Motion block in index.css).
 */
export function useReveal<T extends HTMLElement>() {
  const root = useRef<T>(null)
  useEffect(() => {
    const parts = root.current?.querySelectorAll<HTMLElement>('[data-reveal]') ?? []
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          ;(e.target as HTMLElement).dataset.in = 'true'
          io.unobserve(e.target)
        }
      },
      { rootMargin: '0px 0px -12% 0px' },
    )
    parts.forEach((p) => io.observe(p))
    return () => io.disconnect()
  }, [])
  return root
}
