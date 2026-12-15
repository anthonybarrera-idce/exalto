/** What sounds in one measure, for playing the score back on the Review screen. */
import { beats, isRest, near, VOICES, type Bar, type Voice } from "@/lib/notes"
import type { Note, Page } from "@/lib/studio"

/** One sound: when it starts, how long, and the written notes it comes from (several when tied). A rest is a cue too (pitch "REST"): silent, but shown while it is counted. */
export type Cue = { at: number; dur: number; pitch: string; voice: Voice; notes: { pi: number; note: Note }[] }

/** A measure's notes in order for one voice, across its pieces (a measure cut by a line break). */
export const barNotes = (pages: Page[], bar: Bar, voice: Voice): Note[] =>
  bar.pieces.flatMap(({ pi, mi }) => pages[pi]?.measures[mi]?.[voice] ?? [])

/** The notes to sound in a measure (beats from its start) and how long the measure lasts. Tied notes sound once. */
export function barCues(pages: Page[], bar: Bar, muted: readonly Voice[] = []): { len: number; cues: Cue[] } {
  const cues: Cue[] = []
  let len = 0
  for (const voice of VOICES) {
    const notes = bar.pieces.flatMap(({ pi, mi }) => (pages[pi]?.measures[mi]?.[voice] ?? []).map((note) => ({ pi, note })))
    len = Math.max(len, beats(notes.map((x) => x.note)))
    if (muted.includes(voice)) continue
    let at = 0
    let tied: Cue | null = null
    for (const x of notes) {
      const n = x.note
      if (isRest(n.pitch)) (tied = null), cues.push({ at, dur: n.dur, pitch: n.pitch, voice, notes: [x] })
      else if (tied && tied.pitch === n.pitch) (tied.dur += n.dur), tied.notes.push(x)
      else cues.push((tied = { at, dur: n.dur, pitch: n.pitch, voice, notes: [x] }))
      if (n.tie !== "start" && n.tie !== "continue") tied = null
      at += n.dur
    }
  }
  return { len, cues: cues.sort((a, b) => a.at - b.at) }
}

/**
 * Where each piece of a measure starts (beats from the measure's start) and the page it is on. A
 * measure cut by a page break (the last bar of a page finished by the pickup on the next) has a piece
 * on each page: playback turns the page when the second piece starts, not at the next measure.
 */
export function pieceStarts(pages: Page[], bar: Bar): { pi: number; at: number }[] {
  let at = 0
  return bar.pieces.map(({ pi, mi }) => {
    const m = pages[pi]?.measures[mi]
    const start = { pi, at }
    at += m ? Math.max(...VOICES.map((v) => beats(m[v] ?? []))) : 0
    return start
  })
}

/** Beats from the start of the measure to note `i` of `voice`. */
export const onsetOf = (notes: Note[], i: number) => beats(notes.slice(0, i))

/** The notes of the other voices that start together with note `i` of `voice` (the chord it belongs to). */
export function chordMates(m: Record<Voice, Note[]>, voice: Voice, i: number): { voice: Voice; i: number }[] {
  const at = onsetOf(m[voice], i)
  const out: { voice: Voice; i: number }[] = []
  for (const v of VOICES) {
    if (v === voice) continue
    let t = 0
    for (let k = 0; k < m[v].length; k++) {
      if (near(t, at)) {
        out.push({ voice: v, i: k })
        break
      }
      t += m[v][k].dur
    }
  }
  return out
}

const PLAIN = [4, 2, 1, 0.5, 0.25]
export const isDotted = (d: number) => PLAIN.some((p) => near(d, p * 1.5))
export const isTriplet = (d: number) => PLAIN.some((p) => near(d, (p * 2) / 3))
/** Add or take off the dot (a triplet length is left alone). */
export const toggleDot = (d: number) => (isDotted(d) ? d / 1.5 : isTriplet(d) ? d : d * 1.5)
/** Make it a triplet length, or back to the plain one (a dotted length is left alone). */
export const toggleTriplet = (d: number) => (isTriplet(d) ? d * 1.5 : isDotted(d) ? d : (d * 2) / 3)
