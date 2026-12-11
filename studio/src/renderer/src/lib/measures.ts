/**
 * Bar lines put right by hand on Review score: the converter sometimes misses one (two measures read as
 * one) or sees one that is not there. A measure can be cut in two at a point on the page, joined with the
 * one beside it, or have the line between them moved; the notes go to the side of the line they are
 * printed on.
 *
 * Verses 2+ have their own pages, and the score puts their words under the notes by counting measures
 * and soprano notes (build_piano_score). So the same change is made to a verse wherever its measures
 * hold as many soprano notes as verse 1's did; `uneven` lists the verses that end up with a different
 * number of measures, whose words may no longer be under the right notes.
 */
import type { Box, Measure, Note, Page } from "./studio.ts"

const VOICES = ["soprano", "alto", "tenor", "bass"] as const
const centre = (n: Note) => (n.box ? (n.box[0] + n.box[2]) / 2 : null)

/** How many of these notes (in order) are printed left of `x`. A note with no square stays with the one before it. */
export function leftOf(notes: Note[], x: number) {
  const k = notes.findIndex((n) => {
    const c = centre(n)
    return c !== null && c >= x
  })
  return k < 0 ? notes.length : k
}

/** Are two measures side by side on one line of music? */
export function sameSystem(a?: Measure, b?: Measure) {
  if (!a?.box || !b?.box) return false
  const over = Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1])
  return over > Math.min(a.box[3] - a.box[1], b.box[3] - b.box[1]) * 0.5
}

/** The measure beside this one on its line (`dir` -1: before, 1: after), or null at the line's end. */
export function beside(page: Page | undefined, mi: number, dir: -1 | 1): number | null {
  const a = page?.measures[mi]
  const b = page?.measures[mi + dir]
  return a && b && sameSystem(a, b) ? mi + dir : null
}

const at = (pages: Page[], pi: number, mi: number) => pages.slice(0, pi).reduce((n, p) => n + p.measures.length, 0) + mi
const find = (pages: Page[], flat: number): { page: Page; mi: number } | null => {
  for (const page of pages) {
    if (flat < page.measures.length) return { page, mi: flat }
    flat -= page.measures.length
  }
  return null
}
const total = (pages: Page[]) => pages.reduce((n, p) => n + p.measures.length, 0)

/** Cut `m` in two: `take(voice, notes)` says how many of a voice's notes stay in the first. */
function cut(page: Page, mi: number, x: number | null, take: (v: (typeof VOICES)[number], notes: Note[]) => number) {
  const m = page.measures[mi]
  const first: Measure = { ...m, soprano: [], alto: [], tenor: [], bass: [] }
  const second: Measure = { soprano: [], alto: [], tenor: [], bass: [] }
  for (const v of VOICES) {
    const k = take(v, m[v])
    first[v] = m[v].slice(0, k)
    second[v] = m[v].slice(k)
  }
  if (m.box && x !== null) {
    first.box = [m.box[0], m.box[1], x, m.box[3]]
    second.box = [x, m.box[1], m.box[2], m.box[3]]
  } else delete first.box
  page.measures.splice(mi, 1, first, second)
}

function glue(page: Page, mi: number) {
  const [a, b] = [page.measures[mi], page.measures[mi + 1]]
  const one: Measure = { ...a }
  for (const v of VOICES) one[v] = [...a[v], ...b[v]]
  if (a.box && b.box) one.box = [Math.min(a.box[0], b.box[0]), Math.min(a.box[1], b.box[1]), Math.max(a.box[2], b.box[2]), Math.max(a.box[3], b.box[3])]
  else if (b.box) one.box = b.box
  page.measures.splice(mi, 2, one)
}

/** The same point across a verse's own measure, by how far along the measure it is. */
const across = (from: Box, x: number, to?: Box) => (to ? Math.round(to[0] + ((x - from[0]) / Math.max(1, from[2] - from[0])) * (to[2] - to[0])) : null)

export type BarEdit = { uneven: number[] }
const done = (pages: Page[], extra: Page[][]): BarEdit => ({ uneven: extra.flatMap((v, k) => (v.length && total(v) !== total(pages) ? [k + 2] : [])) })

/**
 * Add a bar line at `x` (page pixels) inside measure `mi` of page `pi`. Changes `pages` and `extra` in
 * place; null when the point is not inside the measure.
 */
export function splitMeasure(pages: Page[], extra: Page[][], pi: number, mi: number, x: number): BarEdit | null {
  const m = pages[pi]?.measures[mi]
  if (!m?.box || !(x > m.box[0] + 2 && x < m.box[2] - 2)) return null
  x = Math.round(x)
  const flat = at(pages, pi, mi)
  const sop = m.soprano.length
  const k = leftOf(m.soprano, x)
  for (const verse of extra) {
    const spot = find(verse, flat)
    const vm = spot?.page.measures[spot.mi]
    if (!spot || !vm || vm.soprano.length !== sop || total(verse) !== total(pages)) continue
    const vx = across(m.box, x, vm.box)
    cut(spot.page, spot.mi, vx, (v, notes) => (v === "soprano" ? k : vx === null ? notes.length : leftOf(notes, vx)))
  }
  cut(pages[pi], mi, x, (_, notes) => leftOf(notes, x))
  return done(pages, extra)
}

/** Take out the bar line between measure `mi` and the next on its line: they become one measure. */
export function joinMeasures(pages: Page[], extra: Page[][], pi: number, mi: number): BarEdit | null {
  const page = pages[pi]
  if (!page || beside(page, mi, 1) === null) return null
  const flat = at(pages, pi, mi)
  const counts = [page.measures[mi].soprano.length, page.measures[mi + 1].soprano.length]
  for (const verse of extra) {
    const spot = find(verse, flat)
    if (!spot || total(verse) !== total(pages)) continue
    const [a, b] = [spot.page.measures[spot.mi], spot.page.measures[spot.mi + 1]]
    if (!a || !b || a.soprano.length !== counts[0] || b.soprano.length !== counts[1]) continue
    glue(spot.page, spot.mi)
  }
  glue(page, mi)
  return done(pages, extra)
}

/** Move the bar line between measure `mi` and the next on its line to `x`. */
export function moveBarLine(pages: Page[], extra: Page[][], pi: number, mi: number, x: number): BarEdit | null {
  const page = pages[pi]
  if (!page || beside(page, mi, 1) === null) return null
  const [a, b] = [page.measures[mi].box!, page.measures[mi + 1].box!]
  if (!(x > a[0] + 2 && x < b[2] - 2)) return null
  const pickup = page.measures[mi].pickup
  if (!joinMeasures(pages, extra, pi, mi) || !splitMeasure(pages, extra, pi, mi, x)) return null
  if (pickup) page.measures[mi].pickup = pickup
  return done(pages, extra)
}
