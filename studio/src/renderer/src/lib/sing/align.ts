/**
 * Put syllables under notes: which note starts which syllable, which notes are held under the
 * syllable before (a melisma), and which two Spanish syllables share one note (sinalefa).
 *
 * The words and the notes are both known, so this is mostly counting: the same number of syllables as
 * notes goes one for one. When they differ, the take decides where (a note the singer started a new
 * sound on takes a syllable; one sung straight through is held), helped by what hymns usually do:
 * short notes are slurred more often than long ones, a repeated pitch is a new syllable, and a rest
 * ends the syllable before it. Without a take the same rules place the words by the notes alone.
 */
import type { Syllable } from "./syllables.ts"

export type AlignNote = {
  /** Length in beats (a tied note counts once, with its whole length) */
  dur: number
  /** A rest comes right before it */
  restBefore?: boolean
  /** Same pitch as the note before it */
  samePitch?: boolean
  /** From the take: how clearly a new sound starts on this note, 0..1 (leave out when there is no take) */
  onset?: number
  /** From the take: the singer sings during this note (leave out when there is no take) */
  sung?: boolean
}

export type Placed = {
  /** The text under the note; null for a held note or one left without words */
  text: string | null
  /** The word continues on the next note that has text */
  joins: boolean
  /** Held under the syllable before (melisma) */
  held: boolean
  /** Two or more syllables share this note (sinalefa) */
  merged: boolean
  /** The take was unclear here: worth a look */
  unsure: boolean
}

export type Alignment = {
  notes: Placed[]
  /** Syllables that found no note (more words than notes) */
  left: string[]
  /** Notes at the end left without words */
  empty: number
}

const HOLD_BASE = 1.2
const MERGE_BASE = 1.3
const EMPTY = 5
const LEFT = 6
const AUDIO = 1.6
const clampLn = (p: number) => -Math.log(Math.min(0.95, Math.max(0.05, p)))

export function align(notes: AlignNote[], syls: Syllable[]): Alignment {
  const N = notes.length
  const M = syls.length
  const heard = notes.some((n) => n.onset !== undefined)
  // Far fewer words than notes and no take to say where they go: they are the start of the passage, one note each.
  if (!heard && N - M > Math.max(4, N * 0.25)) {
    const plain = notes.map((_, i): Placed => ({ text: syls[i]?.text ?? null, joins: syls[i]?.joins ?? false, held: false, merged: false, unsure: false }))
    return { notes: plain, left: [], empty: N - M }
  }
  const start = (n: AlignNote) => (n.onset === undefined ? 0 : AUDIO * clampLn(0.15 + 0.85 * n.onset)) + (n.sung === false ? 3 : 0)
  // (a slur usually runs from a note onto one no shorter than it: two eighths, not a quarter onto an eighth)
  const hold = (n: AlignNote, before: AlignNote) =>
    HOLD_BASE + Math.min(n.dur, 2) + (before.dur > n.dur ? 0.3 : 0) + (n.samePitch ? 1.5 : 0) + (n.onset === undefined ? 0 : AUDIO * clampLn(1 - 0.85 * n.onset)) + (n.sung === false ? 2 : 0)
  const empty = (n: AlignNote) => (n.sung === false ? 0.4 : EMPTY)

  // best[i][k][open]: cheapest way to finish from note i with k syllables placed; open = the note before carries a syllable (it can be held).
  const idx = (i: number, k: number, open: number) => (i * (M + 1) + k) * 2 + open
  const best = new Float64Array((N + 1) * (M + 1) * 2)
  const move = new Int8Array((N + 1) * (M + 1) * 2) // 1..3 = start with that many syllables, -1 = hold, -2 = empty
  for (let k = 0; k <= M; k++) best[idx(N, k, 0)] = best[idx(N, k, 1)] = (M - k) * LEFT
  for (let i = N - 1; i >= 0; i--) {
    const n = notes[i]
    for (let k = M; k >= 0; k--) {
      for (let open = 0; open < 2; open++) {
        let cost = empty(n) + best[idx(i + 1, k, 0)]
        let mv = -2
        if (open && i > 0 && !n.restBefore) {
          const c = hold(n, notes[i - 1]) + best[idx(i + 1, k, 1)]
          if (c < cost) (cost = c), (mv = -1)
        }
        let merge = 0
        for (let m = 1; m <= 3 && k + m <= M; m++) {
          if (m > 1) {
            const s = syls[k + m - 2]
            if (!s.elides) break
            merge += MERGE_BASE - s.elideWeight
          }
          const c = start(n) + merge + best[idx(i + 1, k + m, 1)]
          // (ties go to the plain reading: one syllable, one note)
          if (c < cost - 1e-9) (cost = c), (mv = m)
        }
        best[idx(i, k, open)] = cost
        move[idx(i, k, open)] = mv
      }
    }
  }

  const out: Placed[] = []
  let k = 0
  let open = 0
  for (let i = 0; i < N; i++) {
    const mv = move[idx(i, k, open)]
    const n = notes[i]
    if (mv > 0) {
      const group = syls.slice(k, k + mv)
      out.push({
        // (two words sharing a note keep their space: "de a"; two syllables of one word run together: "sea")
        text: group.map((s, g) => s.text + (g < group.length - 1 && !s.joins ? " " : "")).join(""),
        joins: group[group.length - 1].joins,
        held: false,
        merged: mv > 1,
        unsure: heard && ((n.onset ?? 1) < 0.2 || n.sung === false),
      })
      k += mv
      open = 1
    } else if (mv === -1) {
      out.push({ text: null, joins: false, held: true, merged: false, unsure: heard && (n.onset ?? 0) > 0.6 })
      open = 1
    } else {
      out.push({ text: null, joins: false, held: false, merged: false, unsure: false })
      open = 0
    }
  }
  let trailing = 0
  for (let i = N - 1; i >= 0 && !out[i].text && !out[i].held; i--) trailing++
  return { notes: out, left: syls.slice(k).map((s) => s.text), empty: k >= M ? trailing : 0 }
}
