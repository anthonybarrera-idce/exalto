/** Tests for meter changes inside a hymn (lib/notes.ts): a measure's own time_signature holds until the next change. */
import assert from "node:assert/strict"
import { test } from "node:test"
import { barLengths, barMeters, barStatus, groupBars, measureTs, setBarMeter } from "./notes.ts"
import type { Measure, Page } from "./studio.ts"

const m = (durs: number[], extra: Partial<Measure> = {}): Measure => {
  const notes = () => durs.map((dur) => ({ pitch: "C4", dur }))
  return { soprano: notes(), alto: notes(), tenor: notes(), bass: notes(), ...extra }
}
/** 4/4 with one 2/4 bar, then back to 4/4 (like "Sobre todo"). */
const sobreTodo = (): Page[] => [{ time_signature: "4/4", measures: [m([4]), m([2, 2]), m([1, 1], { time_signature: "2/4" }), m([4], { time_signature: "4/4" }), m([4])] }]

test("measureTs reads a measure's own meter", () => {
  assert.equal(measureTs(m([4], { time_signature: " 2 / 4 " })), "2/4")
  assert.equal(measureTs(m([4], { time_signature: "x" })), null)
  assert.equal(measureTs(m([4])), null)
})

test("a 2/4 bar inside 4/4 passes the check and isn't joined", () => {
  const pages = sobreTodo()
  const bars = groupBars(pages, 4)
  assert.equal(bars.length, 5)
  assert.deepEqual(barMeters(pages, bars, "4/4"), ["4/4", "4/4", "2/4", "4/4", "4/4"])
  assert.deepEqual(barLengths(pages, bars, 4), [4, 4, 2, 4, 4])
  assert.deepEqual(barStatus(pages, bars, 4), [true, true, true, true, true])
  // Without the change, bar 3 is off.
  delete pages[0].measures[2].time_signature
  delete pages[0].measures[3].time_signature
  assert.equal(barStatus(pages, groupBars(pages, 4), 4)[2], false)
})

test("old pages without changes group as before", () => {
  const pages: Page[] = [{ measures: [m([4]), m([2]), m([2]), m([4])] }]
  assert.equal(groupBars(pages, 4).length, 3)
})

test("a split 9/8 bar joins by its own meter in a 6/8 hymn", () => {
  const pages: Page[] = [{ measures: [m([3]), m([1.5, 1.5], { time_signature: "9/8" }), m([1.5]), m([3], { time_signature: "6/8" }), m([1.5]), m([1.5])] }]
  const bars = groupBars(pages, 3)
  assert.deepEqual(bars.map((b) => b.pieces.length), [1, 2, 1, 2])
  assert.deepEqual(barStatus(pages, bars, 3), [true, true, true, true])
})

test("setBarMeter: only this bar, then back; dropping it again leaves no tags", () => {
  const pages: Page[] = [{ measures: [m([4]), m([4]), m([1, 1]), m([4]), m([4])] }]
  const bars = groupBars(pages, 4)
  const one = setBarMeter(pages, bars, 2, "2/4", "4/4", true)
  assert.deepEqual(one[0].measures.map((x) => x.time_signature), [undefined, undefined, "2/4", "4/4", undefined])
  assert.equal(pages[0].measures[2].time_signature, undefined) // the input isn't changed
  const back = setBarMeter(one, groupBars(one, 4), 2, null, "4/4", true)
  assert.deepEqual(back[0].measures.map((x) => x.time_signature), [undefined, undefined, undefined, undefined, undefined])
})

test("setBarMeter: a lasting change, and a repeat of the meter in force is dropped", () => {
  const pages: Page[] = [{ measures: [m([3]), m([3]), m([3]), m([3])] }]
  const bars = groupBars(pages, 3)
  const out = setBarMeter(pages, bars, 1, "3/4", "6/8", false)
  assert.deepEqual(out[0].measures.map((x) => x.time_signature), [undefined, "3/4", undefined, undefined])
  const same = setBarMeter(out, groupBars(out, 3), 2, "3/4", "6/8", false)
  assert.deepEqual(same[0].measures.map((x) => x.time_signature), [undefined, "3/4", undefined, undefined])
})
