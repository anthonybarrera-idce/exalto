import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'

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

/** A pale shape note placed behind the content. `className` gives its place, width and tint. */
export function Deco({ head, className }: { head: Head; className: string }) {
  return (
    <span aria-hidden="true" className={`pointer-events-none absolute ${className}`}>
      <ShapeNote head={head} />
    </span>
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
