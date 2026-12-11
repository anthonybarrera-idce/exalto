/** Tests for bar lines put right by hand (lib/measures.ts). */
import assert from "node:assert/strict"
import { test } from "node:test"
import { beside, joinMeasures, moveBarLine, splitMeasure } from "./measures.ts"
import type { Measure, Note, Page } from "./studio.ts"

/** A note printed at `x` (no `x`: a note with no square). */
const n = (pitch: string, x?: number, syllable?: string): Note => ({ pitch, dur: 1, ...(x === undefined ? {} : { box: [x - 10, 100, x + 10, 120] }), syllable: syllable ?? null })
const m = (x0: number, x1: number, soprano: Note[], bass: Note[] = [], y = 50): Measure => ({ soprano, alto: [], tenor: [], bass, box: [x0, y, x1, y + 200] })
const names = (page: Page) => page.measures.map((x) => x.soprano.map((s) => s.pitch).join(" "))

test("a bar line added inside a measure sends each note to the side it is printed on", () => {
  const pages: Page[] = [{ measures: [m(0, 400, [n("C4", 50), n("D4", 150), n("E4"), n("F4", 250), n("G4", 350)], [n("C3", 60), n("G2", 260)]), m(400, 600, [n("A4", 500)])] }]
  const done = splitMeasure(pages, [], 0, 0, 200)
  assert.deepEqual(done, { uneven: [] })
  // (E4 has no square: it stays with the note before it)
  assert.deepEqual(names(pages[0]), ["C4 D4 E4", "F4 G4", "A4"])
  assert.deepEqual(pages[0].measures.map((x) => x.box), [[0, 50, 200, 250], [200, 50, 400, 250], [400, 50, 600, 250]])
  assert.deepEqual(pages[0].measures.map((x) => x.bass.map((b) => b.pitch)), [["C3"], ["G2"], []])
  assert.equal(splitMeasure(pages, [], 0, 0, 900), null, "a point outside the measure does nothing")
})

test("joining takes the line out again, and only measures side by side on one line can be joined", () => {
  const pages: Page[] = [{ measures: [m(0, 200, [n("C4", 50)]), m(200, 400, [n("D4", 250)]), m(0, 300, [n("E4", 100)], [], 400)] }]
  assert.equal(beside(pages[0], 1, 1), null)
  assert.equal(joinMeasures(pages, [], 0, 1), null, "the next measure is on the line below")
  assert.ok(joinMeasures(pages, [], 0, 0))
  assert.deepEqual(names(pages[0]), ["C4 D4", "E4"])
  assert.deepEqual(pages[0].measures[0].box, [0, 50, 400, 250])
})

test("moving a bar line moves the notes it passes, and a first measure stays a pickup", () => {
  const pages: Page[] = [{ measures: [{ ...m(0, 200, [n("C4", 50), n("D4", 150)]), pickup: true }, m(200, 400, [n("E4", 250), n("F4", 350)])] }]
  assert.ok(moveBarLine(pages, [], 0, 0, 100))
  assert.deepEqual(names(pages[0]), ["C4", "D4 E4 F4"])
  assert.deepEqual([pages[0].measures[0].box, pages[0].measures[1].box], [[0, 50, 100, 250], [100, 50, 400, 250]])
  assert.deepEqual(pages[0].measures.map((x) => !!x.pickup), [true, false])
})

test("the other verses' measures are changed the same way, so their words stay under the same notes", () => {
  const pages: Page[] = [{ measures: [m(0, 400, [n("C4", 50), n("D4", 150), n("E4", 250), n("F4", 350)]), m(400, 600, [n("G4", 500)])] }]
  // Verse 2 is on its own slide, printed at twice the size; verse 3 saw the bar line already.
  const v2: Page[] = [{ measures: [m(0, 800, [n("C4", 100, "a"), n("D4", 300, "b"), n("E4", 500, "c"), n("F4", 700, "d")]), m(800, 1200, [n("G4", 1000, "e")])] }]
  const v3: Page[] = [{ measures: [m(0, 200, [n("C4", 50), n("D4", 150)]), m(200, 400, [n("E4", 250), n("F4", 350)]), m(400, 600, [n("G4", 500)])] }]
  const extra = [v2, v3]
  assert.deepEqual(splitMeasure(pages, extra, 0, 0, 200), { uneven: [] })
  assert.deepEqual(v2[0].measures.map((x) => x.soprano.map((s) => s.syllable).join("")), ["ab", "cd", "e"])
  assert.deepEqual(v2[0].measures[0].box, [0, 50, 400, 250])
  assert.equal(v3[0].measures.length, 3, "a verse that already had the line is left as it is")
  // A line then taken out of verse 1 only where a verse differs: verse 3 is named as out of step.
  v3[0].measures[0].soprano.pop()
  assert.deepEqual(joinMeasures(pages, extra, 0, 0), { uneven: [3] })
  assert.deepEqual([v2[0].measures.length, v3[0].measures.length], [2, 3])
})
