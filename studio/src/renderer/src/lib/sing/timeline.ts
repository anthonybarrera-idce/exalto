/**
 * The notes a singer sings in a stretch of the hymn, on one voice's line, and putting proposed
 * syllables onto them (components/sing-along.tsx).
 *
 * Where the words live (same as the Lyrics screen's syllable editor): verse 1 and the chorus on the
 * score's own notes; each later verse on its own pages (`extra_verses`), soprano only, matched to the
 * score by measure and place in the measure. Tenor and bass may carry words of their own in verse 1.
 */
import { groupBars, isRest, type Bar, type Voice } from "../notes.ts"
import type { Note, Page } from "../studio"
import { analyse, estimateLag, onsetAt, sungBetween, type Envelope } from "./onsets.ts"
import { align, type AlignNote, type Alignment } from "./align.ts"
import type { Syllable } from "./syllables.ts"

/** One sung note: where it is in the score and when it sounds. */
export type SungNote = {
  /** Measure (index into the score's bars) and the note's place among that voice's notes in the measure */
  bar: number
  j: number
  /** Page and stored measure of the note, and its index there */
  pi: number
  mi: number
  i: number
  pitch: string
  /** Beats from the start of the stretch, and how long it sounds (tied notes included) */
  beat: number
  dur: number
  restBefore: boolean
  samePitch: boolean
}

export type Stretch = { notes: SungNote[]; /** Length in beats */ len: number; /** Every sound of the line, rests left out, for the guide */ voice: Voice }

const lineOf = (pages: Page[], bar: Bar, voice: Voice) =>
  bar.pieces.flatMap(({ pi, mi }) => (pages[pi]?.measures[mi]?.[voice] ?? []).map((note, i) => ({ pi, mi, i, note })))

/** The sung notes of `voice` in measures `from`..`to` (inclusive). A note tied from the one before is part of that note. */
export function sungNotes(pages: Page[], bars: Bar[], voice: Voice, from: number, to: number, barLen: number): Stretch {
  const notes: SungNote[] = []
  let beat = 0
  let tiedTo: SungNote | null = null
  let rest = true
  let lastPitch = ""
  for (let b = Math.max(0, from); b <= Math.min(to, bars.length - 1); b++) {
    let t = beat
    let longest = 0
    for (const v of ["soprano", "alto", "tenor", "bass"] as const) longest = Math.max(longest, lineOf(pages, bars[b], v).reduce((a, x) => a + x.note.dur, 0))
    lineOf(pages, bars[b], voice).forEach((x, j) => {
      const n = x.note
      if (isRest(n.pitch)) (rest = true), (tiedTo = null)
      else if (tiedTo && tiedTo.pitch === n.pitch) tiedTo.dur += n.dur
      else {
        tiedTo = { bar: b, j, pi: x.pi, mi: x.mi, i: x.i, pitch: n.pitch, beat: t, dur: n.dur, restBefore: rest && notes.length > 0, samePitch: !rest && lastPitch === n.pitch }
        notes.push(tiedTo)
        rest = false
        lastPitch = n.pitch
      }
      if (!isRest(n.pitch) && n.tie !== "start" && n.tie !== "continue") tiedTo = null
      t += n.dur
    })
    beat += longest || barLen
  }
  return { notes, len: beat, voice }
}

/**
 * The note that holds a sung note's words for a verse: the score's own note for verse 1, else the note
 * at the same place in that verse's pages. `make`: add it when the verse's slide had fewer notes read there.
 */
export function wordNote(pages: Page[], bars: Bar[], verse: Page[] | null, voice: Voice, n: SungNote, barLen: number, make = false): Note | null {
  if (!verse) return pages[n.pi]?.measures[n.mi]?.[voice][n.i] ?? null
  const own = groupBars(verse, barLen)[n.bar]
  if (!own) return null
  const row = () => own.pieces.flatMap(({ pi, mi }) => verse[pi].measures[mi].soprano)
  if (!row()[n.j] && make) {
    const main = lineOf(pages, bars[n.bar], "soprano")
    const last = own.pieces[own.pieces.length - 1]
    const target = verse[last.pi].measures[last.mi].soprano
    for (let have = row().length; have <= n.j && main[have]; have++) target.push({ pitch: main[have].note.pitch, dur: main[have].note.dur, tie: null, syllable: null, syllabic: null })
  }
  return row()[n.j] ?? null
}

/** How many of the score's measures a later verse's pages cover (it has the verse, not the chorus). */
export const verseBars = (verse: Page[], barLen: number) => groupBars(verse, barLen).length

export type Proposal = {
  /** One per sung note, in order */
  text: (string | null)[]
  joins: boolean[]
}

/**
 * Write a proposal onto the notes (mutates `pages`, or `verse` for a later verse), then set every
 * syllable's place in its word along the whole line from "the word continues" alone.
 */
export function applyProposal(pages: Page[], bars: Bar[], verse: Page[] | null, voice: Voice, stretch: SungNote[], p: Proposal, barLen: number) {
  stretch.forEach((n, k) => {
    const text = p.text[k]?.trim() || null
    const note = wordNote(pages, bars, verse, voice, n, barLen, !!text)
    if (!note) return
    note.syllable = text
    note.syllabic = text ? (p.joins[k] ? "begin" : "single") : null
  })
  const whole = sungNotes(pages, bars, voice, 0, bars.length - 1, barLen).notes
  let prev = false
  for (const n of whole) {
    const note = wordNote(pages, bars, verse, voice, n, barLen)
    if (!note) continue
    if (!note.syllable) {
      note.syllabic = null
      continue
    }
    const joins = note.syllabic === "begin" || note.syllabic === "middle"
    note.syllabic = prev ? (joins ? "middle" : "end") : joins ? "begin" : "single"
    prev = joins
  }
}

export type Take = { pcm: Float32Array; rate: number }
export type Placement = Alignment & { /** Seconds the singing ran behind (+) or ahead (-) of the notes, as measured from the take */ lag: number }

/**
 * Place `syls` on the stretch's notes. With a take, each note gets what the take shows at its start;
 * `trim` (seconds) shifts the take by hand on top of the measured lag. `env` may be passed to reuse the analysis.
 */
export function place(stretch: SungNote[], syls: Syllable[], bpm: number, take?: Take | null, trim = 0, env?: Envelope): Placement {
  const spb = 60 / bpm
  if (!take) return { ...align(stretch.map((n) => ({ dur: n.dur, restBefore: n.restBefore, samePitch: n.samePitch })), syls), lag: 0 }
  const e = env ?? analyse(take.pcm, take.rate)
  const lag = estimateLag(e, stretch.map((n) => n.beat * spb))
  const shift = lag + trim
  const notes: AlignNote[] = stretch.map((n) => {
    const t0 = n.beat * spb + shift
    const t1 = t0 + n.dur * spb
    return { dur: n.dur, restBefore: n.restBefore, samePitch: n.samePitch, onset: onsetAt(e, t0), sung: sungBetween(e, t0 + 0.03, Math.max(t0 + 0.08, t1 - 0.03)) }
  })
  return { ...align(notes, syls), lag }
}

/** The beat each measure of a stretch starts on (same clock as `sungNotes`), for following along while recording. */
export function barStarts(pages: Page[], bars: Bar[], from: number, to: number, barLen: number): number[] {
  const out: number[] = []
  let beat = 0
  for (let b = Math.max(0, from); b <= Math.min(to, bars.length - 1); b++) {
    out.push(beat)
    let longest = 0
    for (const v of ["soprano", "alto", "tenor", "bass"] as const) longest = Math.max(longest, lineOf(pages, bars[b], v).reduce((a, x) => a + x.note.dur, 0))
    beat += longest || barLen
  }
  return out
}
