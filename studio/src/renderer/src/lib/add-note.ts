/**
 * Adding a note the converter missed by marking its notehead on the page image.
 *
 * From the square's position: the measure (the measure box under it), the staff and pitch (each
 * staff's line spacing is read off its detected noteheads, as in note-spot.ts), the voice and the
 * place in that voice (from the notes around it), and a length (from the note the staff's other
 * voice sings there). The reviewer can change all of them afterwards in the note editor.
 *
 * The new note keeps its square in `box` and is marked `added`; both are optional fields of a note
 * in transcription.json. practice.json and the MusicXML are built from the notes themselves, so
 * the mobile app reads an added note like any other.
 */
import { beats, DURATIONS, isRest, keyAcc, parsePitch, type Voice } from "@/lib/notes"
import type { Box, Head, Measure, Note, Page } from "@/lib/studio"

const LETTERS = "CDEFGAB"
const EPS = 1e-3
const REACH = 60 // pixels: how far outside every measure box a square may sit and still land in the nearest measure
/** Middle line of each staff, in scale steps above C0: B4 (treble), D3 (bass). */
const MID_STEP = [34, 22]
const STAFF_VOICES: [Voice, Voice][] = [["soprano", "alto"], ["tenor", "bass"]]

const cx = (b: Box) => (b[0] + b[2]) / 2
const cy = (b: Box) => (b[1] + b[3]) / 2
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]

function step(pitch: string): number | null {
  const p = parsePitch(pitch)
  return p ? p.octave * 7 + LETTERS.indexOf(p.letter) : null
}

/** How a staff maps height on the page to scale steps. */
type Fit = { stepAt: (y: number) => number; yAt: (step: number) => number }

function fitStaff(heads: Head[]): Fit | null {
  const pts = heads.flatMap((h) => {
    const s = step(h.pitch)
    return s == null ? [] : [{ s, y: (h.y0 + h.y1) / 2 }]
  })
  if (!pts.length) return null
  const n = pts.length
  const ms = pts.reduce((a, p) => a + p.s, 0) / n
  const my = pts.reduce((a, p) => a + p.y, 0) / n
  const sxx = pts.reduce((a, p) => a + (p.s - ms) ** 2, 0)
  const sxy = pts.reduce((a, p) => a + (p.s - ms) * (p.y - my), 0)
  // Pixels per scale step (negative: higher notes sit higher on the page). With too few heads to
  // tell, a notehead is one staff space tall, i.e. two steps.
  const slope = sxx > 0 && sxy < 0 ? sxy / sxx : -median(heads.map((h) => h.y1 - h.y0)) / 2
  if (!slope) return null
  return { stepAt: (y) => Math.round(ms + (y - my) / slope), yAt: (s) => my + slope * (s - ms) }
}

/** The two staves (treble, bass) of the system a measure is on. */
function staffFits(page: Page, measure: Box): [Fit | null, Fit | null] {
  const heads = page.heads ?? []
  const ids = new Set(heads.filter((h) => (h.y0 + h.y1) / 2 >= measure[1] && (h.y0 + h.y1) / 2 <= measure[3]).map((h) => h.staff))
  // (the converter numbers staves down the page: even = treble, odd = bass)
  const fit = (parity: number) => {
    const id = [...ids].find((s) => s % 2 === parity)
    return id == null ? null : fitStaff(heads.filter((h) => h.staff === id))
  }
  return [fit(0), fit(1)]
}

function pitchAt(fit: Fit, y: number, fifths: number): string {
  const s = fit.stepAt(y)
  const letter = LETTERS[((s % 7) + 7) % 7]
  return `${letter}${keyAcc(letter, fifths)}${Math.floor(s / 7)}`
}

/**
 * Where a square reads on the staff it sits on (as `placeNote` reads it): the scale step at its centre,
 * and the pitch there or `shift` steps away, in a key. Null when it isn't on a measure with a staff.
 */
export function readSquare(page: Page, box: Box): { step: number; at: (shift: number, fifths: number) => string } | null {
  const y = cy(box)
  const m = page.measures[measureAt(page, cx(box), y)]
  if (!m?.box) return null
  const fits = staffFits(page, m.box)
  const d = fits.map((f, k) => (f ? Math.abs(y - f.yAt(MID_STEP[k])) : Infinity))
  const fit = fits[d[0] !== d[1] ? (d[0] < d[1] ? 0 : 1) : y < cy(m.box) ? 0 : 1]
  if (!fit) return null
  const step = fit.stepAt(y)
  return { step, at: (shift, fifths) => pitchAt({ ...fit, stepAt: () => step + shift }, y, fifths) }
}

/** A square the usual size of a notehead on this page, centred on a point. */
export function headBox(page: Page, x: number, y: number): Box {
  const heads = page.heads ?? []
  const w = heads.length ? median(heads.map((h) => h.x1 - h.x0)) : 30
  const h = heads.length ? median(heads.map((h) => h.y1 - h.y0)) : 28
  return [Math.round(x - w / 2), Math.round(y - h / 2), Math.round(x + w / 2), Math.round(y + h / 2)]
}

/** The measure a square belongs to: the one under its centre, else the nearest close by. */
function measureAt(page: Page, x: number, y: number): number {
  let best = -1
  let bestD = REACH
  page.measures.forEach((m, mi) => {
    const b = m.box
    if (!b) return
    const d = Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3]))
    if (d < bestD || (d === bestD && best < 0)) (best = mi), (bestD = d)
  })
  return best
}

/** Where a note (by index) starts in its voice, in beats from the start of the measure. */
const onset = (ns: Note[], i: number) => beats(ns.slice(0, i))

/** Index of the voice's note drawn at `x` (within a notehead's width), or -1. */
function noteAtX(ns: Note[], x: number, tol: number): number {
  let best = -1
  let bestD = tol
  ns.forEach((n, i) => {
    if (!n.box) return
    const d = Math.abs(cx(n.box) - x)
    if (d <= bestD) (best = i), (bestD = d)
  })
  return best
}

/** Where a note goes in a voice by its place across the page: before the first note drawn to its right. */
export function indexByX(ns: Note[], x: number): number {
  const i = ns.findIndex((n) => n.box && cx(n.box) > x)
  return i < 0 ? ns.length : i
}

/** The longest standard note length that fits in `room` beats. */
const fitDur = (room: number) => DURATIONS.find((d) => d.dur <= room + EPS)?.dur ?? 1

/** What placing a square does to the page's notes: splice `notes` in at `at` (over `remove` notes). */
export type Placement = { mi: number; voice: Voice; at: number; remove: number; notes: Note[]; /** index of the new note */ i: number }

/**
 * Work out the note for a square placed on the page, or null when it isn't on a measure.
 * - A rest the converter left in place of a missed notehead is taken over by the note.
 * - Where the converter gave both voices the one notehead it found (a unison), the square moves
 *   the upper or lower voice's note to the missed head instead of adding a third note.
 * `want` puts the note in that voice instead of working the voice out.
 * `hint`: what was read off the page under the square (lib/note-guess.ts): its pitch ("REST" for a
 * rest) and length are used in place of the ones worked out here.
 */
export function placeNote(page: Page, box: Box, fifths: number, want?: Voice, hint?: { pitch?: string; dur?: number }): Placement | null {
  const x = cx(box)
  const y = cy(box)
  const mi = measureAt(page, x, y)
  const m = page.measures[mi]
  if (!m?.box) return null

  // Staff: the one whose middle line is nearest. Pitch: the line or space at the square's centre.
  const fits = staffFits(page, m.box)
  let staff = y < cy(m.box) ? 0 : 1
  const d = fits.map((f, k) => (f ? Math.abs(y - f.yAt(MID_STEP[k])) : Infinity))
  if (d[0] !== d[1]) staff = d[0] < d[1] ? 0 : 1
  // (the pitch is always read on the staff the square sits on, also for a voice chosen from the other one)
  const fit = fits[staff]
  if (want) staff = STAFF_VOICES[0].includes(want) ? 0 : 1
  const [up, low] = STAFF_VOICES[staff]
  const spot = fit ? pitchAt(fit, y, fifths) : lastPitch(m, up) ?? (staff === 0 ? "C5" : "E3")
  const pitch = hint?.pitch ?? spot
  // (a rest has no height of its own: it goes by where the square sits)
  const s = step(pitch) ?? step(spot)!
  const fresh = (dur: number, from?: Note): Note => ({ pitch, dur, tie: from?.tie ?? null, syllable: from?.syllable ?? null, syllabic: from?.syllabic ?? null, box, added: true })

  const tol = Math.max(12, (box[2] - box[0]) * 0.75)
  const iu = noteAtX(m[up], x, tol)
  const il = noteAtX(m[low], x, tol)

  // Both voices already have a note here drawn from one notehead: the missed head is one of them.
  if (iu >= 0 && il >= 0) {
    const a = m[up][iu]
    const b = m[low][il]
    if (a.box!.every((v, k) => v === b.box![k])) {
      const voice = want ?? (s >= (step(a.pitch) ?? s) ? up : low)
      const i = voice === up ? iu : il
      const old = m[voice][i]
      return { mi, voice, at: i, remove: 1, notes: [fresh(old.dur, old)], i }
    }
  }

  // Voice: the one with nothing at this spot; else the one waiting on a rest or short on beats;
  // else the one whose notes are nearest in pitch.
  let voice: Voice
  if (want) voice = want
  else if (iu >= 0 !== il >= 0) voice = iu >= 0 ? low : up
  else if (iu >= 0) voice = s >= (step(m[up][iu].pitch) ?? s) ? up : low
  else {
    const gap = (v: Voice) => {
      const ns = m[v]
      const r = ns[indexByX(ns, x) - 1]
      return !!r && isRest(r.pitch) && !r.box
    }
    const near = (v: Voice) => {
      const ss = m[v].flatMap((n) => step(n.pitch) ?? [])
      return ss.length ? Math.abs(ss.reduce((a, b) => a + b, 0) / ss.length - s) : Infinity
    }
    if (gap(up) !== gap(low)) voice = gap(up) ? up : low
    else if (Math.abs(beats(m[up]) - beats(m[low])) > EPS) voice = beats(m[up]) < beats(m[low]) ? up : low
    else voice = near(low) < near(up) ? low : up
  }

  // Length and timing: what another voice sings at this spot (hymns mostly move together).
  const other = voice === up ? low : up
  const others = [other, ...STAFF_VOICES[1 - staff]]
  let like: { dur: number; start: number } | null = null
  for (const v of others) {
    const k = noteAtX(m[v], x, tol)
    if (k >= 0 && !isRest(m[v][k].pitch)) {
      like = { dur: m[v][k].dur, start: onset(m[v], k) }
      break
    }
  }

  const ns = m[voice]
  const at = indexByX(ns, x)
  const rest = ns[at - 1]
  if (rest && isRest(rest.pitch) && !rest.box) {
    // The rest stands in for the missed note: the note takes its place (and what's left stays a rest).
    const start = onset(ns, at - 1)
    const lead = like ? like.start - start : 0
    const blank = (dur: number): Note => ({ pitch: "REST", dur, tie: null, syllable: null, syllabic: null })
    if (like && lead > -EPS && lead < rest.dur - EPS) {
      const dur = Math.min(hint?.dur ?? like.dur, rest.dur - Math.max(0, lead))
      const tail = rest.dur - Math.max(0, lead) - dur
      const notes = [...(lead > EPS ? [blank(lead)] : []), fresh(dur), ...(tail > EPS ? [blank(tail)] : [])]
      return { mi, voice, at: at - 1, remove: 1, notes, i: at - 1 + (lead > EPS ? 1 : 0) }
    }
    if (hint?.dur && hint.dur < rest.dur - EPS) return { mi, voice, at: at - 1, remove: 1, notes: [fresh(hint.dur), blank(rest.dur - hint.dur)], i: at - 1 }
    return { mi, voice, at: at - 1, remove: 1, notes: [fresh(rest.dur)], i: at - 1 }
  }

  // Otherwise it goes in between its neighbours, as long as the other voice's note or the room left.
  const room = Math.max(...(["soprano", "alto", "tenor", "bass"] as const).map((v) => beats(m[v]))) - beats(ns)
  const dur = hint?.dur ?? like?.dur ?? (room > 0.25 - EPS ? fitDur(room) : 1)
  return { mi, voice, at, remove: 0, notes: [fresh(dur)], i: at }
}

function lastPitch(m: Measure, voice: Voice): string | null {
  const ns = m[voice].filter((n) => !isRest(n.pitch))
  return ns[ns.length - 1]?.pitch ?? null
}

/**
 * Move or resize a note's square (mutates a draft page). The note becomes a hand-placed one: its
 * square stays where it was put. Moving it to another line or space re-reads the pitch (resizing
 * never does); moving it past a neighbour changes its place in the voice, and moving it into
 * another measure of the page takes it there (same voice). Returns where the note is now.
 */
export function moveNote(page: Page, mi: number, voice: Voice, i: number, box: Box, fifths: number, reread = true): { mi: number; i: number } {
  const m = page.measures[mi]
  const n = m?.[voice][i]
  if (!m || !n) return { mi, i }
  const old = n.box
  n.box = box
  n.added = true
  const at = reread ? measureAt(page, cx(box), cy(box)) : mi
  const to = at >= 0 && page.measures[at]?.box ? at : mi
  const dest = page.measures[to]
  if (reread && old && m.box && dest.box && !isRest(n.pitch)) {
    const staff = voice === "soprano" || voice === "alto" ? 0 : 1
    const was = staffFits(page, m.box)[staff]
    const now = staffFits(page, dest.box)[staff]
    if (was && now && was.stepAt(cy(old)) !== now.stepAt(cy(box))) n.pitch = pitchAt(now, cy(box), fifths)
  }
  m[voice].splice(i, 1)
  const ns = dest[voice]
  let k = i
  if (to !== mi) k = indexByX(ns, cx(box))
  else {
    // Stay put unless it crossed a neighbouring notehead (rests and notes without a square don't count).
    const before = ns.slice(0, i).reverse().find((o) => o.box)
    const after = ns.slice(i).find((o) => o.box)
    if ((before && cx(before.box!) > cx(box)) || (after && cx(after.box!) < cx(box))) k = indexByX(ns, cx(box))
  }
  ns.splice(k, 0, n)
  return { mi: to, i: k }
}

/** The notes added by hand on a page, with their squares. */
export function addedNotes(page: Page | undefined): { box: Box; pitch: string; mi: number; voice: Voice; i: number }[] {
  const out: { box: Box; pitch: string; mi: number; voice: Voice; i: number }[] = []
  page?.measures.forEach((m, mi) =>
    (["soprano", "alto", "tenor", "bass"] as const).forEach((voice) =>
      m[voice].forEach((n, i) => {
        if (n.added && n.box) out.push({ box: n.box, pitch: n.pitch, mi, voice, i })
      }),
    ),
  )
  return out
}
