/**
 * Where a note sits on the page image for its *current* pitch.
 *
 * A note's `box` is where the converter found its notehead, and stays put when the reviewer changes
 * the pitch. To show the edited note at its new height, read the staff's geometry off the page's
 * detected noteheads (height on the page against scale step, per staff) and move the box there.
 * The stored box is never changed: flags and Save still go by where the head was found.
 */
import { isRest, parsePitch, VOICES } from "@/lib/notes"
import type { Box, Head, Note, Page } from "@/lib/studio"

const TOL = 6 // pixels: a head's centre may sit just outside its note's box
const LETTERS = "CDEFGAB"

/** Scale steps above C0 (one per line or space of the staff). */
function step(pitch: string): number | null {
  const p = parsePitch(pitch)
  return p ? p.octave * 7 + LETTERS.indexOf(p.letter) : null
}

const mid = (h: Head) => (h.y0 + h.y1) / 2

/** The detected notehead a note's box was taken from. */
function headOf(heads: Head[], box: Box): Head | null {
  const cx = (box[0] + box[2]) / 2
  const cy = (box[1] + box[3]) / 2
  let best: Head | null = null
  let bestD = Infinity
  for (const h of heads) {
    if (cx < h.x0 - TOL || cx > h.x1 + TOL || cy < h.y0 - TOL || cy > h.y1 + TOL) continue
    const d = Math.hypot((h.x0 + h.x1) / 2 - cx, mid(h) - cy)
    if (d < bestD) (best = h), (bestD = d)
  }
  return best
}

/** The box to highlight for `note`: its own, moved up or down the staff when its pitch has changed. */
export function noteSpot(page: Page | undefined, note: Note | undefined): Box | null {
  const box = note?.box
  if (!box) return null
  // (a note added by hand shows where its square was put)
  if (!page?.heads?.length || isRest(note.pitch) || note.added) return box
  const head = headOf(page.heads, box)
  const from = head && step(head.pitch)
  const to = step(note.pitch)
  if (!head || from == null || to == null || from === to) return box

  // Height of a scale step on this staff: a line through its heads (centre y against step).
  const pts = page.heads.filter((h) => h.staff === head.staff).flatMap((h) => {
    const s = step(h.pitch)
    return s == null ? [] : [{ s, y: mid(h) }]
  })
  const n = pts.length
  const ms = pts.reduce((a, p) => a + p.s, 0) / n
  const my = pts.reduce((a, p) => a + p.y, 0) / n
  const sxx = pts.reduce((a, p) => a + (p.s - ms) ** 2, 0)
  const sxy = pts.reduce((a, p) => a + (p.s - ms) * (p.y - my), 0)
  let cy: number
  if (sxx > 0 && sxy < 0) {
    // (higher notes sit higher on the page, so the slope is negative)
    cy = my + (sxy / sxx) * (to - ms)
  } else {
    // Too few heads to tell: a notehead is one staff space tall, i.e. two steps.
    cy = mid(head) - ((head.y1 - head.y0) / 2) * (to - from)
  }
  const dy = cy - (box[1] + box[3]) / 2
  return [box[0], box[1] + dy, box[2], box[3] + dy]
}

/** A note changed by hand: where it shows now, where its head was found, and whether it moved. */
export type EditedNote = { box: Box; from: Box; moved: boolean; pitch: string }

const sameBox = (a?: Box, b?: Box) => !!a && !!b && a.every((v, i) => v === b[i])

/**
 * The page's notes that were changed by hand:
 * - the pitch is no longer on the line or space where its notehead was detected (this survives Save,
 *   since the page keeps what was detected), or
 * - the note differs from the last saved one (pitch, accidental, length or tie), for unsaved edits.
 */
export function editedNotes(page: Page | undefined, saved?: Page): EditedNote[] {
  const out: EditedNote[] = []
  page?.measures.forEach((m, mi) =>
    VOICES.forEach((voice) =>
      m[voice].forEach((n) => {
        const spot = noteSpot(page, n)
        if (!n.box || !spot || n.added) return
        const head = page.heads?.length ? headOf(page.heads, n.box) : null
        const offHead = !!head && (isRest(n.pitch) || step(head.pitch) !== step(n.pitch))
        const was = saved?.measures[mi]?.[voice].find((o) => sameBox(o.box, n.box))
        const unsaved = !!was && (was.pitch !== n.pitch || Math.abs(was.dur - n.dur) > 1e-3 || (was.tie ?? null) !== (n.tie ?? null))
        if (offHead || unsaved) out.push({ box: spot, from: n.box, moved: spot[1] !== n.box[1], pitch: n.pitch })
      }),
    ),
  )
  return out
}
