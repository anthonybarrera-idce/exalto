/** Pitch and duration helpers for editing transcribed notes ("Eb4", "F#3", "REST"). */
import type { Measure, Note, Page } from "@/lib/studio"

export const VOICES = ["soprano", "alto", "tenor", "bass"] as const
export type Voice = (typeof VOICES)[number]

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"] as const
const SEMI: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const ACC: Record<string, number> = { "": 0, n: 0, "#": 1, "##": 2, b: -1, bb: -2 }
const SHARP_ORDER = "FCGDAEB"

export type Parsed = { letter: string; acc: string; octave: number }

export const isRest = (p: string) => p.toUpperCase() === "REST"

export function parsePitch(p: string): Parsed | null {
  const m = /^([A-G])(##|bb|#|b|n)?(-?\d)$/.exec(p.trim())
  return m ? { letter: m[1], acc: m[2] === "n" ? "" : (m[2] ?? ""), octave: Number(m[3]) } : null
}

export const formatPitch = ({ letter, acc, octave }: Parsed) => `${letter}${acc}${octave}`

/** Accept what people type: "eb4", "E♭4", "f#3", "Bb 3". */
export function normalizePitch(raw: string): string | null {
  const s = raw.trim().replace(/\s+/g, "").replace(/♭/g, "b").replace(/♯/g, "#").replace(/♮/g, "")
  if (/^rest$/i.test(s)) return "REST"
  const p = parsePitch(s.charAt(0).toUpperCase() + s.slice(1))
  return p ? formatPitch(p) : null
}

export function midi(p: string): number | null {
  const x = parsePitch(p)
  return x ? 12 * (x.octave + 1) + SEMI[x.letter] + ACC[x.acc] : null
}

export const frequency = (p: string) => {
  const m = midi(p)
  return m == null ? null : 440 * 2 ** ((m - 69) / 12)
}

/** "E♭4" for display. */
export const pretty = (p: string) => (isRest(p) ? "Rest" : p.replace("##", "𝄪").replace("bb", "𝄫").replace("#", "♯").replace(/(?<=[A-G])b/, "♭"))

/** The accidental the key signature gives a letter. */
export function keyAcc(letter: string, fifths: number): string {
  if (fifths > 0 && SHARP_ORDER.slice(0, fifths).includes(letter)) return "#"
  if (fifths < 0 && [...SHARP_ORDER].reverse().join("").slice(0, -fifths).includes(letter)) return "b"
  return ""
}

/** One scale step up/down, following the key signature (E♭ major: E♭ → F → G → A♭). */
export function stepPitch(p: string, dir: 1 | -1, fifths: number): string {
  const x = parsePitch(p)
  if (!x) return p
  let i = LETTERS.indexOf(x.letter as (typeof LETTERS)[number]) + dir
  let octave = x.octave
  if (i > 6) (i = 0), octave++
  if (i < 0) (i = 6), octave--
  const letter = LETTERS[i]
  return formatPitch({ letter, acc: keyAcc(letter, fifths), octave })
}

export const octavePitch = (p: string, dir: 1 | -1) => {
  const x = parsePitch(p)
  return x ? formatPitch({ ...x, octave: x.octave + dir }) : p
}

export const setAccidental = (p: string, acc: "" | "#" | "b") => {
  const x = parsePitch(p)
  return x ? formatPitch({ ...x, acc }) : p
}

/** Note lengths in quarter-note beats. */
export const DURATIONS: { dur: number; label: string; short: string }[] = [
  { dur: 4, label: "Whole", short: "1" },
  { dur: 3, label: "Dotted half", short: "½." },
  { dur: 2, label: "Half", short: "½" },
  { dur: 1.5, label: "Dotted quarter", short: "¼." },
  { dur: 1, label: "Quarter", short: "¼" },
  { dur: 0.75, label: "Dotted eighth", short: "⅛." },
  { dur: 0.5, label: "Eighth", short: "⅛" },
  { dur: 1 / 3, label: "Triplet eighth", short: "⅛³" },
  { dur: 0.25, label: "Sixteenth", short: "1/16" },
]
export const durLabel = (d: number) => DURATIONS.find((x) => Math.abs(x.dur - d) < 0.01)?.label ?? `${+d.toFixed(3)} beats`
export const durShort = (d: number) => DURATIONS.find((x) => Math.abs(x.dur - d) < 0.01)?.short ?? `${+d.toFixed(2)}`

export const beats = (notes: Note[]) => notes.reduce((a, n) => a + n.dur, 0)
export const barLength = (ts: string) => {
  const [n, d] = ts.split("/").map(Number)
  return n && d ? (n * 4) / d : 4
}
export const near = (a: number, b: number) => Math.abs(a - b) < 1e-3

/** A measure as seen by the reader: one or two stored pieces (a measure cut by a page/system break). */
export type Piece = { pi: number; mi: number }
export type Bar = { pieces: Piece[]; page: number }

/**
 * A measure's own time signature ("2/4"), when the meter changes at it; null otherwise. A change
 * applies from that measure until the next one; before any, the hymn's meter (the first page's
 * time_signature) holds. Same rule as the converter (deck_batch.measure_ts) and the mobile app.
 */
export function measureTs(m: Measure | undefined): string | null {
  const x = typeof m?.time_signature === "string" ? /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(m.time_signature) : null
  return x && +x[1] > 0 && +x[2] > 0 ? `${+x[1]}/${+x[2]}` : null
}

/**
 * Group stored measures into real ones, the same way the converter rejoins split measures.
 * `bar` is the hymn's bar length; a measure with its own meter (and those after it) use that
 * meter's, and a piece that changes the meter always starts a new measure.
 */
export function groupBars(pages: Page[], bar: number): Bar[] {
  const raw: (Piece & { m: Measure })[] = pages.flatMap((p, pi) => p.measures.map((m, mi) => ({ pi, mi, m })))
  const out: Bar[] = []
  let cur = bar
  for (const r of raw) {
    const own = measureTs(r.m)
    const prev = out[out.length - 1]
    const len = beats(r.m.soprano)
    if (prev && prev.pieces.length === 1 && !own) {
      const pm = pages[prev.pieces[0].pi].measures[prev.pieces[0].mi]
      const pl = beats(pm.soprano)
      const firstPickup = out.length === 1 && pm.pickup
      if (pl > 0 && pl < cur && len > 0 && len < cur && near(pl + len, cur) && !firstPickup) {
        prev.pieces.push({ pi: r.pi, mi: r.mi })
        continue
      }
    }
    if (own) cur = barLength(own)
    out.push({ pieces: [{ pi: r.pi, mi: r.mi }], page: r.pi })
  }
  return out
}

const firstOf = (pages: Page[], b: Bar | undefined) => (b ? pages[b.pieces[0].pi]?.measures[b.pieces[0].mi] : undefined)

/** The meter in force at each bar: its own change, else the last one before it, else the hymn's `ts`. */
export function barMeters(pages: Page[], bars: Bar[], ts: string): string[] {
  let cur = ts
  return bars.map((b) => (cur = measureTs(firstOf(pages, b)) ?? cur))
}

/** Each bar's length in quarter beats, by its meter (`bar`: the hymn's). */
export function barLengths(pages: Page[], bars: Bar[], bar: number): number[] {
  let cur = bar
  return bars.map((b) => {
    const own = measureTs(firstOf(pages, b))
    return (cur = own ? barLength(own) : cur)
  })
}

/** Does every voice of each bar fill its meter? (A short first bar and a last bar completing it are fine.) */
export function barStatus(pages: Page[], bars: Bar[], bar: number): boolean[] {
  const len = (b: Bar, v: Voice) => b.pieces.reduce((a, { pi, mi }) => a + beats(pages[pi].measures[mi][v]), 0)
  const lens = barLengths(pages, bars, bar)
  const first = bars[0] ? len(bars[0], "soprano") : bar
  return bars.map((b, i) => {
    const L = lens[i]
    if (i === 0 && first < L) return true
    if (i === bars.length - 1 && i > 0 && near(first + len(b, "soprano"), L)) return true
    return VOICES.every((v) => near(len(b, v), L) || len(b, v) === 0)
  })
}

/**
 * Change the meter at `bars[i]` to `ts` (null: no change of its own there). With `onlyThis`, the
 * bar after goes back to the meter before it (unless that bar changes the meter itself). Changes
 * that repeat the meter already in force are dropped. Returns new pages; `hymnTs` is the hymn's meter.
 */
export function setBarMeter(pages: Page[], bars: Bar[], i: number, ts: string | null, hymnTs: string, onlyThis = false): Page[] {
  const before = i > 0 ? barMeters(pages, bars, hymnTs)[i - 1] : hymnTs
  const out = pages.map((p) => ({ ...p, measures: p.measures.map((m) => ({ ...m })) }))
  const here = firstOf(out, bars[i])
  if (!here) return pages
  if (ts) here.time_signature = ts
  else delete here.time_signature
  const next = firstOf(out, bars[i + 1])
  if (onlyThis && next && !measureTs(next)) next.time_signature = before
  // Drop changes that don't change anything (and stray ones on a measure's second piece).
  let cur = hymnTs
  bars.forEach((b) => {
    b.pieces.forEach((pc, k) => {
      const m = out[pc.pi]?.measures[pc.mi]
      if (!m || m.time_signature === undefined) return
      const own = measureTs(m)
      if (k > 0 || !own || own === cur) delete m.time_signature
      else cur = own
    })
  })
  return out
}

/** "6/8" → "6/8" if it's a meter Studio can use, else null. */
export const parseMeter = (raw: string) => measureTs({ soprano: [], alto: [], tenor: [], bass: [], time_signature: raw.replace(/\s+/g, "") })
